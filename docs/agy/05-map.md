# 05 3D map, sun, vehicle, timeline

Goal: a 3D map of Bicol from our own files, showing the planned route coloured by sun and shade, the vehicle, and the sun; plus the timeline that moves them.

## Files you may create or change
`src/map/**`, `src/components/Timeline.tsx`, `src/hooks/usePlayback.ts`, `tests/map/**`, and in `src/App.tsx` only the parts that mount the map and timeline.
Packages available: `maplibre-gl`, `three`. Add none.

## Map data (all served from our own site, nothing else may be requested)
- Vector tiles: bundles described in `docs/agy/02-data.md`, listed in `/map/tiles.json`. Protomaps basemap schema v4 (layers `earth`, `water`, `landcover`, `landuse`, `roads`, `buildings`, `places`, `boundaries`, `pois`), max zoom 15, tiles gzip-compressed inside the bundle.
- Terrain: `/map/terrain/{z}/{x}/{y}.png`, Terrarium encoding, z5 to z10.
- Fonts: `/fonts/{fontstack}/{range}.pbf` with `Noto Sans Regular` and `Noto Sans Medium`, ranges 0-255, 256-511 and 8192-8447 only.

## Parts
1. `bundleProtocol.ts`: `maplibregl.addProtocol('bicol', ...)`. Finds the bundle for a tile, fetches each bundle once (share in-flight requests, keep the latest 60 in memory), unzips with `DecompressionStream`, and returns an empty tile for anything missing. The function mapping a tile to its bundle name is pure and tested.
2. `style.ts`: `buildStyle(theme: 'light' | 'dark')`. Quiet land and water so the route stands out; roads by class; town and barangay labels; hillshade from the terrain; 3D buildings (`fill-extrusion`, using `height`, 4 m when missing) from z14, slightly translucent. Terrain exaggeration 1.
3. `routeLayer.ts`: the route line coloured by the chosen seat's exposure: `--shade` at 0 to `--sun` at 1, read from CSS variables. Consecutive samples with the same colour are merged. Ferry parts dashed grey. A casing so it reads on any background. Start and end markers with text labels.
4. `sunLayer.ts`: a Three.js custom layer (`renderingMode: '3d'`), sharing MapLibre's GL context.
   - Vehicle: simple low-poly car, van, jeepney or bus built in code from the `VEHICLES` dimensions, with windows, turned to its heading, standing on the terrain. Scale it up when zoomed out so it stays about 40 px long.
   - Sun: a bright disc on a dome centred on the vehicle, at the true azimuth and elevation, with the day's path as an arc, hour ticks, and a line from the sun to the vehicle. The dome radius follows the zoom so the sun stays in view. Below the horizon: hide the disc and line, and keep the arc faint.
   - `sunOffset(sun: SunPosition, radius: number): [east, north, up]` is pure and tested: azimuth 90 is east, 0 is north, 180 is south.
   - Dispose of everything when the layer is removed.
5. `MapView.tsx`: props `{ plan: TripPlan | null, seatId, vehicleId, index, onPick(lngLat) }`. Fits the route when the plan changes (pitch 55, room for the panel). A follow button keeps the vehicle centred. Click picks a start or end. Bounds limited to Bicol. Attribution visible: "© OpenStreetMap contributors · Protomaps · Terrain: USGS, NOAA (Mapzen)". Follows the system light or dark setting. If WebGL is not available, shows a plain message; the verdict still works.
6. `Timeline.tsx` + `usePlayback.ts`: a slider over samples showing Philippine time and "in sun" or "shade" for the chosen seat, a strip coloured like the route, play and pause (whole trip in 30 s, any length), keyboard control. With reduced motion set, playback steps instead of gliding.

## Rules
- No React state updates on every animation frame; move the map layers through refs.
- Load MapLibre and Three.js with a dynamic import so the form appears first.
- The map must not break when files in `/map/` are missing: check content type and fall back to an empty background plus a short message.

## Done when
Tests for bundle lookup, `sunOffset`, merging of route segments and playback pass; typecheck and lint pass; `npm run build` works.
