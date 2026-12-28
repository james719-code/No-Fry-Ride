# 02 Data: scripts that build the Bicol map files

Goal: Node scripts (ESM, Node 22) that fetch ONLY Bicol data and write the files the app ships in `public/map/`.

## Files you may create
`data/*.mjs`, `data/lib/*.mjs`, `data/README.md`, tests in `tests/data/`. Nothing else. Do not change `data/source/`.
Available packages: `pmtiles`, `pbf`, `@mapbox/vector-tile`, `three`, Node built-ins. Install nothing.
You may make a FEW small network requests to check formats (one or two tiles, one small Overpass query). Do not run the full downloads; the orchestrator does that. Work out what you can from synthetic inputs.

## Inputs
- `data/source/` (from the FieldWise project): `bicol.glb` (3D terrain; its scene `extras` give origin, metres per degree and bounds; X east, Y up, Z south, metres), `provinces.geojson` (6 province outlines, property `name`), `places.json` and `municipalities.json` (7 cities and 107 towns with coordinates and provinceCode).
- Protomaps daily build, e.g. `https://build.protomaps.com/20261228.pmtiles`, read by HTTP range through `PMTiles`. URL is a script argument. Basemap schema v4, max zoom 15.
- Overpass API `https://overpass-api.de/api/interpreter`. One request at a time, User-Agent `route-shade-map-build/1.0`, back off on 429/504. Split Bicol (lat 11.55 to 14.65, lng 122.05 to 124.65) into about 6 boxes, `out:json`, gzip accepted. Save raw replies in `data/raw/` and reuse them.

The connection is slow (about 350 KB/s), so every download must be cached in `data/raw/`, resumable, and show progress.

## Scripts
1. `data/lib/geo.mjs`: point in (multi)polygon with holes, tile bounds, "is this tile or point within N km of the region", length in metres. The region test must be fast enough for 60,000 calls (use a precomputed grid or segment index).
2. `data/build-tiles.mjs <pmtiles-url>`: copy vector tiles z0 to z15 that come within 5 km of the region (z0 to z8: every tile overlapping the box lng 121.5 to 125.2, lat 11.0 to 15.2). Leave each tile's own gzip bytes unchanged (use the archive's raw range reads, or re-gzip). At most 12 parallel reads. To keep the file count low, pack them into bundles:
   - z0 to z9: one bundle `base`. z10 to z12: one per z10 tile. z13 to z15: one per z13 tile. File: `public/map/tiles/{pz}-{px}-{py}.bin` (`base.bin` for the first).
   - Bundle format: `uint32` LE header length H, then H bytes JSON `{ "z/x/y": [offset, length], ... }` with offsets counted from the end of the header, then the tile bytes.
   - `public/map/tiles.json`: `{ version: 1, minzoom: 0, maxzoom: 15, source: <url>, bundles: ["base", "10-861-472", ...] }`.
   - Print bundle count, total size and largest bundle.
   - Also export `readBundle(buffer)` from `data/lib/bundle.mjs`, tested by a round trip.
3. `data/build-terrain.mjs`: turn the GLB terrain mesh into Terrarium-encoded PNG tiles (256 px), `public/map/terrain/{z}/{x}/{y}.png`, z5 to z10, over the model's detail bounds. height = R*256 + G + B/256 - 32768. Interpolate smoothly between mesh vertices, clamp sea to 0, and remove isolated one-vertex spikes. Write the PNG with `node:zlib`. Neighbouring tiles must match at their shared edge. Print the highest point and where it is: it should be near Mayon (123.685, 13.257).
4. `data/build-roads.mjs`: writes `public/map/roads.bin` exactly as `docs/agy/road-file.md` says, from Overpass (`way[highway]`, `way[route=ferry]`, `relation[type=restriction]`, plus nodes). Deduplicate across boxes.
   - Ways: motorway, trunk, primary, secondary, tertiary (all with _link), unclassified, residential, living_street, service (not parking_aisle or driveway), track only when tracktype is grade1 or grade2. Keep ways with at least one node in the region or within 3 km of it. Skip access, vehicle or motor_vehicle = no or private. Keep ferries only if both ends are within 5 km of the region.
   - One-way: `oneway=yes/1/true`, `-1` reversed, `junction=roundabout`, motorway by default.
   - Free-flow speed km/h: motorway 80, trunk 55, primary 50, secondary 42, tertiary 35, unclassified 28, residential 22, living_street 12, service 15, track 12, links 35. A numeric `maxspeed` gives min(maxspeed x 0.85, 90). Unpaved surface x 0.6. Ferry: `duration` tag (HH:MM or minutes) shared by length, otherwise 20 km/h.
   - Split ways at nodes used by two or more kept ways, or twice by one. Ferry ends often stop just short of the road: join a ferry end to the nearest road node within 300 m. Drop disconnected pieces with fewer than 200 nodes, after ferries are joined.
   - Restrictions with a single `via` node: `no_*` becomes a banned triple; `only_*` bans every other edge leaving the via node.
5. `data/build-places.mjs`: writes `public/map/places.json`: array of `[name, kind, area, lng, lat, rank]`, lower rank = more important. Start with the 114 cities and towns from `data/source` (rank by population). Add named OSM objects from Overpass (`out center`): place=village/hamlet/suburb/quarter/neighbourhood, bus stations, ferry terminals, airports, malls, markets, hospitals, universities, colleges, schools, town halls, hotels, attractions, beaches. `area` is "Town, Province": province from the outlines, town from the nearest town centre in that province. Drop duplicates with the same name within 300 m. Under 4 MB.
6. `data/build-all.mjs`: runs the scripts in order with timings.

## Done when
Tests in `tests/data/` cover geometry, bundles, terrain encoding and edge matching, way splitting, one-way handling, turn restrictions, ferry joining and a round trip of `roads.bin`, and pass with `npx vitest run tests/data`. Parsing lives in importable functions, separate from downloads. `node data/build-terrain.mjs` needs no network: run it and report the result. List anything you could not test.
