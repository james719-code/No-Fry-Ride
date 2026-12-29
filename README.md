# No-Fry Ride

No-Fry Ride tells a passenger travelling in the Bicol Region which seat in a car, commuter van, jeepney, or provincial bus stays out of direct sun for their trip.

## Running locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Build the offline map, terrain, road graph, and place index following [data/README.md](data/README.md).
3. Start the dev server:
   ```bash
   npm run dev
   ```

## How the answer is worked out

- Your trip is routed offline across a Bicol road and ferry graph, scaled by the traffic level you pick.
- The route is split into short steps (at most 15 seconds each) with location, travel heading, and Philippine clock time, leaving ferry crossings out of the seat totals.
- At each step, the sun's azimuth and elevation are calculated and rotated into the vehicle's own frame.
- The land toward the sun is checked against the terrain, so a mountain that hides a low sun counts as shade.
- For every seat, rays from head, torso, and lap are tested against the vehicle's window openings so light never passes through walls or the roof.
- Passenger seats are ranked by weighted sun time across the road part of the trip, and the shadiest seats are recommended.

## Limits

- Covers the Bicol Region only.
- Assumes a clear sky with no clouds.
- Ignores shade from trees, buildings, overhangs, and window tint.
- Travel times are estimates: assumed speeds by road type, slower for vans, buses and jeepneys, with a manual traffic setting instead of live traffic.
- Vehicle dimensions, window openings, and seat layouts are typical estimates, not exact blueprints.
- The vehicle is treated as level: tilt on uphill, downhill and banked roads is not counted, and hills do not change the travel time.
- Mountain shade uses coarse terrain (heights about 650 m apart, peaks 3-9% low). It covers mountains more than 1 km away; smaller hills beside the road are not counted.

## Data credits

- Map features, roads, and place names: OpenStreetMap contributors, under the Open Database License (ODbL).
- Vector map tiles: Protomaps.
- Terrain elevation: USGS and NOAA, via Mapzen.
- Bicol provincial boundaries: geoBoundaries.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
```
