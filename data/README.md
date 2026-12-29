# Bicol Map Data Pipeline

Node 22 ESM scripts that build all static map assets shipped in `public/map/` for the Bicol Region.

## Scripts

Run individually or all at once with `build-all.mjs`:

```bash
# Run everything in order with timings
node data/build-all.mjs https://build.protomaps.com/YYYYMMDD.pmtiles

# Or run individual stages:
node data/build-terrain.mjs
node data/build-tiles.mjs https://build.protomaps.com/YYYYMMDD.pmtiles
node data/build-roads.mjs
node data/build-road-heights.mjs
node data/build-places.mjs
```

### 1. `data/build-terrain.mjs` (offline)
- Input: the 12 Copernicus GLO-30 files in `data/raw/copernicus-dem-30m/` (176.6 MB, `Copernicus_DSM_COG_10_N{11-14}_00_E{122-124}_00_DEM.tif` from the public `copernicus-dem-30m` bucket on AWS), averaged to about 150 m, and `data/source/bicol.glb` for the land around them
- Output: `public/map/terrain/{z}/{x}/{y}.png` (z5–z10, 256×256 RGB Terrarium PNGs over `detailBounds`)
- Removes isolated one-vertex spikes, smoothly interpolates triangles using monotonicity-clamped cubic Bezier patches, clamps sea to `0 m`, aligns pixel edges across neighbouring tiles (`px = 255` matches `px = 0` of `x + 1`), and encodes PNGs with `node:zlib`.
- Formula: `height = R * 256 + G + B / 256 - 32768`.

### 2. `data/build-tiles.mjs <pmtiles-url>`
- Input: remote Protomaps daily build PMTiles archive (v4 schema, z0–z15) + `data/source/provinces.geojson`
- Output:
  - `public/map/tiles/base.bin` (z0–z9)
  - `public/map/tiles/10-{px}-{py}.bin` (z10–z12 grouped by z10 ancestor)
  - `public/map/tiles/13-{px}-{py}.bin` (z13–z15 grouped by z13 ancestor)
  - `public/map/tiles.json` (`{ version: 1, minzoom: 0, maxzoom: 15, source, bundles }`)
- Keeps z0–z8 overlapping `[121.5, 11.0, 125.2, 15.2]` and z9–z15 within 5 km of the Bicol province outlines.
- Preserves each tile's original gzip bytes via raw PMTiles reads (up to 12 concurrent requests).
- Bundle format: `uint32` LE header length `H`, `H` bytes JSON `{ "z/x/y": [offset, length] }` (offsets from end of header), followed by raw tile bytes.
- Caches completed bundles in `data/raw/tiles/<sourceHash>/` for resumable downloads.

### 3. `data/build-roads.mjs`
- Input: Overpass API (`way[highway]`, `way[route=ferry]`, `relation[type=restriction]`, nodes) split into 6 Bicol boxes, plus `data/source/provinces.geojson`.
- Output: `public/map/roads.bin` matching `docs/agy/road-file.md`.
- Sends one Overpass request at a time with `User-Agent: route-shade-map-build/1.0`, gzip encoding, exponential backoff on 429/504, and caches each raw box in `data/raw/roads/box-{i}.json.gz`.
- Filters drivable roads within 3 km and ferries with both ends within 5 km of Bicol, applies one-way / speed / unpaved / ferry duration rules, joins dangling ferry ends to the nearest road node within 300 m, splits ways at shared/repeated nodes, drops disconnected fragments smaller than 200 nodes, and encodes single-`via`-node `no_*` and `only_*` turn restrictions.

### 3b. `data/build-road-heights.mjs` (offline)
- Input: `public/map/roads.bin` and the Copernicus files.
- Output: `public/map/road-heights.bin`: a uint32 count, then the height of every road shape point as uint16 tenths of a metre. Run it again after rebuilding the roads; the app ignores it if the counts differ.

### 4. `data/build-places.mjs`
- Input: `data/source/places.json`, `data/source/municipalities.json`, `data/source/provinces.geojson`, and Overpass API (`out center`) split into 6 boxes cached in `data/raw/places/box-{i}.json.gz`.
- Output: `public/map/places.json` — compact array of `[name, kind, area, lng, lat, rank]` (under 4 MB), starting with the 114 Bicol cities and towns ranked by population, followed by named OSM villages, landmarks, transport hubs, and amenities deduplicated within 300 m.

### 5. `data/walk/` (walking shade)
Needs Python 3.13 with `pip install duckdb rasterio numpy`. Run in this order:

```bash
node data/walk/pull-footpaths.mjs
node data/walk/find-height-tiles.mjs
python data/walk/pull.py
python data/walk/build.py
```

- Input: Overture building outlines, Google Open Buildings 2.5D heights, WRI and Meta tree heights (only windows around the 114 towns are read), OpenStreetMap footpaths, and the streets in `data/raw/roads/`.
- Output: `public/map/walk/{town id}.bin.gz` and `index.json`. The file layout is described at the top of `build.py`; the reader is `parseWalkTown` in `src/core/walk.ts`.

### 6. `data/speeds/` (real driving speeds)
- `pull-gps.mjs` collects the public, timestamped GPS tracks shared on OpenStreetMap over Bicol into `data/raw/gps/`. It keeps positions and times only, never names.
- `measure.mjs` matches them to roads and prints the real speed by road type and by how built-up the place is. The results are written by hand into `SPEED_KMH` in `data/lib/roads.mjs`; rebuild the roads after changing them.
- Limits: 900,000 points from 1,156 recordings, mostly 2010 to 2013. The vehicle is unknown, so anything that never passes 35 km/h is left out as walking or cycling. There are none between Lagonoy and Caramoan, and few on small roads.
- Bus, van and jeepney times are fitted to the 13 trips in `tests/core/travelTimes.test.ts`. They come from a local rider (Naga to Caramoan), [GaminTraveler](https://www.gamintraveler.com/2023/11/09/how-to-get-from-naga-to-caramoan/), [LakbayPinas](https://lakbaypinas.com/caramoan-island-hopping-diy-travel-tips-itinerary/), [Rome2Rio](https://www.rome2rio.com/s/Legazpi/Naga-City-Central-Jeep-Terminal), [Gecko Routes](https://www.geckoroutes.com/philippines/legazpi-to-donsol/), [Tabaco City](https://tabacocity.com.ph/?p=44) and other travel guides.

## Libraries (`data/lib/`)
- `geo.mjs` — point-in-polygon with holes, Web Mercator tile math, geodesic distance, and grid-indexed region proximity checks (`createRegionIndex`).
- `bundle.mjs` — `packBundle`, `readBundle`, `bundleNameForTile`.
- `dem.mjs` — Copernicus GeoTIFF decoder, height lookup, and averaged heights for the map tiles.
- `terrain.mjs` — GLB terrain parser, isolated spike filter, smooth mesh sampler, Terrarium codec, and `node:zlib` RGB PNG encoder/decoder.
- `overpass.mjs` — box splitting, sequential cached Overpass fetcher with backoff, and element deduplication.
- `roads.mjs` — pure road/ferry/restriction graph builder, binary encoder (`encodeRoads`), and validator/reader (`parseRoads`).
- `places.mjs` — pure base-town loader, OSM POI classifier, province/nearest-town area assignment, and 300 m deduplicator.
- `tiles.mjs` — exact quadtree tile enumerator and concurrency helper.

## Testing

```bash
npx vitest run tests/data
```
