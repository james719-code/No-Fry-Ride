"""Builds public/map/walk/: one gzipped file per town with its streets and how much sky the
buildings and trees leave open on each side of them. Needs data/walk/pull.py first.

File layout (little-endian, after gunzip): uint32 header length, JSON header padded to 4 bytes, then
nodes lng, lat (int32 millionths) | edges from, to, first point, first spot, name (uint32, the two
"first" arrays have one extra entry) | points lng, lat (int32) | edge metres (float32) |
skyline (12 bytes per spot and side: 24 directions of 4 bits, left side then right side).
"""
import glob, gzip, json, math, struct, sys, time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.warp import transform

sys.path.insert(0, str(Path(__file__).parent))
from pull import CRS, OUT as RAW, STEP, towns

OUT = Path('public/map/walk')
SPOT_M = 10
BINS = 24
# Skyline steps in degrees. Finer where the sun spends the morning and afternoon.
LEVELS = np.array([0, 5, 10, 15, 20, 25, 30, 36, 42, 48, 55, 62, 70, 78, 85, 90], 'float32')
DISTANCES = np.concatenate([np.arange(1, 20, 1.5), np.arange(20, 50, 3), np.arange(50, 121, 8)])
BODY_M = 1.2  # height of the walker's chest
PLAIN_BUILDING_M = 3.5
SMALLEST_TREE_M = 3
# How far from the middle of the street people walk
SIDE_M = {'trunk': 6, 'primary': 5, 'secondary': 4.5, 'tertiary': 4, 'unclassified': 3, 'residential': 3,
          'living_street': 2.5, 'service': 2, 'track': 1.5}
PATHS = {'footway', 'path', 'pedestrian', 'steps', 'cycleway'}


def load_ways():
    nodes, ways = {}, {}
    for f in glob.glob('data/raw/roads/*.json.gz') + glob.glob('data/raw/footpaths/*.json.gz'):
        for e in json.load(gzip.open(f, 'rt', encoding='utf8'))['elements']:
            if e['type'] == 'node':
                nodes[e['id']] = (e['lon'], e['lat'])
            elif e['type'] == 'way':
                t = e.get('tags', {})
                kind = t.get('highway', '').removesuffix('_link')
                if (kind in SIDE_M or kind in PATHS) and t.get('foot') != 'no' \
                        and t.get('access') not in ('private', 'no') and t.get('service') != 'driveway':
                    ways[e['id']] = (kind, t.get('name', ''), e['nodes'])
    return nodes, ways


def graph(t, nodes, ways, xy):
    """Streets inside the town square, cut at crossings, keeping only the connected main part."""
    w, n, size = t['west'] + 130, t['north'] - 130, 2 * t['half'] - 260
    inside = {i for i, (x, y) in xy.items() if w <= x <= w + size and n - size <= y <= n}
    runs = []
    for kind, name, ids in ways:
        run = []
        for i in ids + [None]:
            if i in inside:
                run.append(i)
            else:
                if len(run) > 1:
                    runs.append((kind, name, run))
                run = []
    uses = Counter(i for _, _, r in runs for i in r)
    for _, _, r in runs:
        uses[r[0]] += 1
        uses[r[-1]] += 1
    edges = []
    for kind, name, r in runs:
        start = 0
        for k in range(1, len(r)):
            if uses[r[k]] > 1:
                if r[start] != r[k] or k - start > 2:
                    edges.append((kind, name, r[start:k + 1]))
                start = k
    parent = {}

    def find(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for _, _, r in edges:
        parent[find(r[0])] = find(r[-1])
    if not edges:
        return []
    main = Counter(find(r[0]) for _, _, r in edges).most_common(1)[0][0]
    return [e for e in edges if find(e[2][0]) == main]


def widen(mask, px):
    for _ in range(px):
        m = mask.copy()
        m[1:] |= mask[:-1]; m[:-1] |= mask[1:]; m[:, 1:] |= mask[:, :-1]; m[:, :-1] |= mask[:, 1:]
        mask = m
    return mask


def highest_near(a, px=1):
    out = a.copy()
    for dy in range(-px, px + 1):
        for dx in range(-px, px + 1):
            out = np.maximum(out, np.roll(a, (dy, dx), (0, 1)))
    return out


def line_up(presence, built, px=8):
    """Google's heights sit several metres off the outlines. Finds the (down, right) shift that fits best."""
    mid, half = built.shape[0] // 2, min(400, built.shape[0] // 2 - px)
    view = (slice(mid - half, mid + half),) * 2
    target = built[view] - built[view].mean()
    best, shift = 0, (0, 0)
    for dy in range(-px, px + 1):
        for dx in range(-px, px + 1):
            moved = np.roll(presence, (dy, dx), (0, 1))[view]
            fit = float((target * moved).sum() / (moved.std() + 1e-6))
            if fit > best:
                best, shift = fit, (dy, dx)
    return shift


def build(job):
    t, edges, xy, lnglat, outlines = job
    grid = from_origin(t['west'], t['north'], STEP, STEP)
    raw = np.load(RAW / f"{t['id']}.npz")
    size = raw['height'].shape[0]
    built = rasterize(((g, 1) for g in outlines), (size, size), transform=grid, dtype='uint8').astype(bool) \
        if outlines else np.zeros((size, size), bool)
    shift = line_up(np.maximum(raw['presence'], 0).astype('float32'), built.astype('float32'))
    found = (raw['height'] > -900) & (raw['presence'] > 20)
    measured = highest_near(np.roll(np.where(found, raw['height'] / 10, 0).astype('float32'), shift, (0, 1)))

    # Outlines and streets do not line up perfectly, so keep the walking space clear
    street = np.zeros((size, size), bool)
    by_side = defaultdict(list)
    for kind, _, r in edges:
        by_side[SIDE_M.get(kind, 0)].append({'type': 'LineString', 'coordinates': [xy[i] for i in r]})
    for side, lines in by_side.items():
        m = rasterize(((g, 1) for g in lines), (size, size), transform=grid, dtype='uint8', all_touched=True).astype(bool)
        street |= widen(m, round((side + 0.5) / STEP))
    height = np.where(built & ~street, np.where(measured > 2, np.clip(measured, 2.5, 60), PLAIN_BUILDING_M), 0)
    canopy = raw['canopy']
    trees = (canopy < 255) & (canopy >= SMALLEST_TREE_M) & ~built
    height = np.where(trees, np.maximum(height, canopy), height).astype('float32')

    node_ids, names = {}, {'': 0}
    frm, to, first_point, first_spot, name_of, metres = [], [], [0], [0], [], []
    points, spots = [], []
    for kind, name, r in edges:
        frm.append(node_ids.setdefault(r[0], len(node_ids)))
        to.append(node_ids.setdefault(r[-1], len(node_ids)))
        name_of.append(names.setdefault(name, len(names)))
        points += [lnglat[i] for i in r]
        first_point.append(len(points))
        p = np.array([xy[i] for i in r])
        along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        metres.append(along[-1])
        count = max(1, round(along[-1] / SPOT_M))
        at = (np.arange(count) + 0.5) / count * along[-1]
        k = np.clip(np.searchsorted(along, at, 'right') - 1, 0, len(r) - 2)
        length = np.maximum(along[k + 1] - along[k], 1e-6)
        d = (p[k + 1] - p[k]) / length[:, None]
        mid = p[k] + d * (at - along[k])[:, None]
        side = SIDE_M.get(kind, 0)
        left = np.stack([-d[:, 1], d[:, 0]], 1) * side
        spots.append(np.stack([mid + left, mid - left], 1))
        first_spot.append(first_spot[-1] + count)
    if not edges:
        return None
    s = np.concatenate(spots).reshape(-1, 2)

    skyline = np.zeros((len(s), BINS), 'float32')
    for b in range(BINS):
        az = math.radians(b * 360 / BINS)
        for dist in DISTANCES:
            col = ((s[:, 0] + math.sin(az) * dist - t['west']) / STEP).astype('int32').clip(0, size - 1)
            row = ((t['north'] - s[:, 1] - math.cos(az) * dist) / STEP).astype('int32').clip(0, size - 1)
            np.maximum(skyline[:, b], (height[row, col] - BODY_M) / dist, out=skyline[:, b])
    degrees = np.degrees(np.arctan(skyline))
    # Standing under a tree shades from every side
    col = ((s[:, 0] - t['west']) / STEP).astype('int32')
    row = ((t['north'] - s[:, 1]) / STEP).astype('int32')
    under = trees[row, col]
    degrees[under] = 90
    level = np.abs(degrees[..., None] - LEVELS).argmin(-1).astype('uint8')
    packed = level[:, 0::2] | level[:, 1::2] << 4

    ids = list(node_ids)
    head = {'version': 1, 'nodes': len(ids), 'edges': len(edges), 'points': len(points), 'spots': len(s) // 2,
            'names': list(names)}
    text = json.dumps(head, ensure_ascii=False, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    e6 = lambda v: np.round(np.array(v) * 1e6).astype('<i4').tobytes()
    body = [struct.pack('<I', len(text)), text, e6([lnglat[i][0] for i in ids]), e6([lnglat[i][1] for i in ids]),
            *(np.array(a, '<u4').tobytes() for a in (frm, to, first_point, first_spot, name_of)),
            e6([p[0] for p in points]), e6([p[1] for p in points]),
            np.array(metres, '<f4').tobytes(), packed.tobytes()]
    data = gzip.compress(b''.join(body), 9, mtime=0)
    (OUT / f"{t['id']}.bin.gz").write_bytes(data)

    near = highest_near(street, 8)  # within about 16 m of a street
    lng, lat = transform(CRS, 'EPSG:4326', [t['west'] + 130, t['west'] + 2 * t['half'] - 130],
                         [t['north'] - 2 * t['half'] + 130, t['north'] - 130])
    return {'id': t['id'], 'name': t['name'], 'bounds': [round(v, 5) for v in (lng[0], lat[0], lng[1], lat[1])],
            'streetKm': round(float(sum(metres)) / 1000, 1), 'buildings': len(outlines),
            'heights': round(float(((measured > 2) & built).sum() / max(1, built.sum())), 2),
            'trees': bool((canopy[near] < 255).mean() > 0.9), 'treeShare': round(float(under.mean()), 2),
            'bytes': len(data), 'shiftM': [round(shift[1] * STEP), round(-shift[0] * STEP)]}


def main():
    import duckdb
    start = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    todo = [t for t in towns() if (RAW / f"{t['id']}.npz").exists()]
    nodes, ways = load_ways()
    ids = list({i for _, _, r in ways.values() for i in r if i in nodes})
    xs, ys = map(np.array, transform('EPSG:4326', CRS, [nodes[i][0] for i in ids], [nodes[i][1] for i in ids]))
    print(len(ways), 'ways', round(time.time() - start), 's', flush=True)
    c = duckdb.connect()
    c.execute('install spatial; load spatial')
    c.execute(f"""create table b as select st_geomfromwkb(st_aswkb(st_transform(geometry, 'EPSG:4326', '{CRS}', always_xy := true))) g
      from '{(RAW / 'buildings.parquet').as_posix()}'""")
    c.execute('create table bx as select g, st_xmin(g) x0, st_xmax(g) x1, st_ymin(g) y0, st_ymax(g) y1 from b')
    print('buildings ready', round(time.time() - start), 's', flush=True)

    def jobs():
        for t in todo:
            w, n, side = t['west'], t['north'], 2 * t['half']
            m = np.flatnonzero((xs > w) & (xs < w + side) & (ys < n) & (ys > n - side))
            xy = {ids[k]: (float(xs[k]), float(ys[k])) for k in m}
            near = [v for v in ways.values() if any(i in xy for i in v[2])]
            edges = graph(t, nodes, near, xy)
            used = {i for _, _, r in edges for i in r}
            rows = c.execute('select st_asgeojson(g) from bx where x0 < ? and x1 > ? and y0 < ? and y1 > ?',
                             [w + side, w, n, n - side]).fetchall()
            yield t, edges, {i: xy[i] for i in used}, {i: nodes[i] for i in used}, [json.loads(r[0]) for r in rows]

    with ProcessPoolExecutor(6) as pool:
        done = [r for r in pool.map(build, jobs()) if r]
    done.sort(key=lambda r: r['name'])
    print('height shifts (east, north) in metres', Counter(tuple(r.pop('shiftM')) for r in done).most_common(6))
    (OUT / 'index.json').write_text(json.dumps(done, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    print(len(done), 'towns', round(sum(r['bytes'] for r in done) / 1e6, 1), 'MB', round(time.time() - start), 's')
    for r in done:
        if '-v' in sys.argv or r['buildings'] < 300 or not r['trees'] or r['heights'] < 0.5 or r['streetKm'] < 5:
            print(r)


if __name__ == '__main__':
    main()
