"""Downloads what the walking mode needs into data/raw/walk/ (see data/README.md).

Buildings: Overture Maps outlines. Heights: Google Open Buildings 2.5D Temporal (2023).
Trees: Meta and WRI canopy height v2. Only the windows around the 114 Bicol towns are read.
Finished towns are kept, so a stopped run can be started again.
"""
import json, math, os, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='60',
                  GDAL_HTTP_MAX_RETRY='4', GDAL_HTTP_RETRY_DELAY='2', GDAL_CACHEMAX='256', VSI_CACHE='TRUE', GDAL_INGESTED_BYTES_AT_OPEN='65536')
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.transform import Affine
from rasterio.warp import reproject, transform, transform_bounds
from rasterio.windows import Window, from_bounds

OUT = Path('data/raw/walk')
CRS = 'EPSG:32651'
STEP = 2.0  # metres per pixel
CITY_HALF, TOWN_HALF = 3000, 1700
OVERTURE = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-12-16.0/theme=buildings/type=building/'
OVERTURE_FILES = ['part-00383-280a1ccd-dfa6-55ea-b443-36fdfe897511-c000.zstd.parquet',
                  'part-00382-615e7341-a2f0-532b-b692-bf2121ba99c5-c000.zstd.parquet']
CANOPY = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/'


def towns():
    rows = json.load(open('data/source/municipalities.json', encoding='utf8'))
    rows += [r for r in json.load(open('data/source/places.json', encoding='utf8')) if r['kind'] == 'City']
    xs, ys = transform('EPSG:4326', CRS, [r['coordinates'][0] for r in rows], [r['coordinates'][1] for r in rows])
    for r, x, y in zip(rows, xs, ys):
        half = CITY_HALF if r.get('kind') == 'City' else TOWN_HALF
        yield {'id': r['id'], 'name': r['name'], 'half': half,
               'west': round(x / STEP) * STEP - half, 'north': round(y / STEP) * STEP + half}


def buildings():
    out = OUT / 'buildings.parquet'
    if out.exists():
        return
    import duckdb
    c = duckdb.connect()
    c.execute("install httpfs; load httpfs; set threads=12; set enable_progress_bar=false")
    c.execute(f"""copy (select sources[1].dataset source, height, num_floors, geometry from read_parquet(?)
      where bbox.xmin < 124.65 and bbox.xmax > 122.05 and bbox.ymin < 14.65 and bbox.ymax > 11.55)
      to '{out.as_posix()}.part' (format parquet, compression zstd)""", [[OVERTURE + f for f in OVERTURE_FILES]])
    os.replace(f'{out}.part', out)
    print('buildings', c.execute(f"select source, count(*) from '{out.as_posix()}' group by 1").fetchall(), flush=True)


def quadkey(lng, lat, z=10):
    n = 2 ** z
    x = int((lng + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return ''.join(str((x >> i & 1) + 2 * (y >> i & 1)) for i in range(z - 1, -1, -1))


def paste(target, url, bands, t, detail_m, skip):
    """Fills target (bands, rows, cols) from one remote file, reading it at about detail_m per pixel.

    False when the file does not exist."""
    try:
        with rasterio.open('/vsicurl/' + url) as src:
            box = transform_bounds(CRS, src.crs, t['west'], t['north'] - 2 * t['half'], t['west'] + 2 * t['half'], t['north'])
            window = from_bounds(*box, src.transform).round_offsets().round_lengths()
            window = window.intersection(Window(0, 0, src.width, src.height))
            metres = src.res[0] * (math.cos(math.radians(13.4)) if src.crs.to_epsg() == 3857 else 1)
            shrink = max(1, detail_m / metres)
            data = src.read(bands, window=window, out_shape=(len(bands), round(window.height / shrink), round(window.width / shrink)))
            moved = src.window_transform(window) * Affine.scale(window.width / data.shape[2], window.height / data.shape[1])
            crs = src.crs
    except rasterio.errors.WindowError:
        return True
    except rasterio.errors.RasterioIOError as e:
        if '404' in str(e) or 'not recognized' in str(e) or 'does not exist' in str(e):
            return False
        raise
    layer = np.full(target.shape, skip, 'float32')
    reproject(data.astype('float32'), layer, src_transform=moved, src_crs=crs, src_nodata=skip, dst_nodata=skip,
              dst_transform=from_origin(t['west'], t['north'], STEP, STEP), dst_crs=CRS,
              resampling=Resampling.nearest if len(bands) == 1 else Resampling.bilinear)
    good = layer != skip
    target[good] = layer[good]
    return True


def pull(t, tiles):
    out = OUT / f"{t['id']}.npz"
    size = int(2 * t['half'] / STEP)
    w, n, s, e = t['west'], t['north'], t['north'] - 2 * t['half'], t['west'] + 2 * t['half']
    built = np.full((2, size, size), -99, 'float32')
    for tile in tiles:
        if tile['x'] < e and tile['x'] + tile['w'] > w and tile['y'] > s and tile['y'] - tile['h'] < n:
            paste(built, tile['url'], [2, 3], t, 4, -99)
    lngs, lats = transform(CRS, 'EPSG:4326', [w, e, w, e], [n, n, s, s])
    canopy = np.full((1, size, size), 255, 'float32')
    for key in {quadkey(a, b) for a, b in zip(lngs, lats)}:
        paste(canopy, f'{CANOPY}{key}.tif', [1], t, 2.3, 255)
    part = OUT / f"{t['id']}.part.npz"
    np.savez_compressed(part, height=(built[0] * 10).astype('int16'),
                        presence=(np.maximum(built[1], -1) * 100).astype('int8'),
                        canopy=canopy[0].astype('uint8'), west=w, north=n, half=t['half'])
    os.replace(part, out)


if __name__ == '__main__':
    start = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    tiles = json.load(open('data/raw/open-buildings/tiles.json'))
    todo = [t for t in towns() if not (OUT / f"{t['id']}.npz").exists()]
    failed = []

    def run(t):
        try:
            pull(t, tiles)
        except Exception as e:
            failed.append(t['name'])
            print('failed', t['name'], str(e)[:160], flush=True)
        else:
            print(t['name'], round(time.time() - start), 's', flush=True)

    if 'buildings' in sys.argv:
        buildings()
        sys.exit()
    if len(sys.argv) > 1:
        todo = [t for t in todo if t['name'] in sys.argv[1:]]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(run, todo))
    buildings()
    print('done', len(todo) - len(failed), 'failed', failed, round(time.time() - start), 's')
    sys.exit(bool(failed))
