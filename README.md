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
- Uphill and downhill roads tilt the vehicle, using the slope of the road averaged over about 300 m.
- The land toward the sun is checked against the terrain, so a mountain that hides a low sun counts as shade.
- For every seat, rays from head, torso, and lap are tested against the vehicle's window openings so light never passes through walls or the roof.
- Passenger seats are ranked by weighted sun time across the road part of the trip, and the shadiest seats are recommended.

## Limits

- Covers the Bicol Region only.
- Assumes a clear sky with no clouds.
- Ignores shade from trees, buildings, overhangs, and window tint.
- Travel times are estimates: assumed speeds by road type, slower for vans, buses and jeepneys, with a manual traffic setting instead of live traffic.
- Vehicle dimensions, window openings, and seat layouts are typical estimates, not exact blueprints.
- Sideways tilt on banked curves is not counted, and hills do not change the travel time.
- Road slopes come from heights 30 m apart that include trees and roofs, so they are estimates, roughest on forest roads. They are capped at 18%.
- Mountain shade uses heights averaged over about 150 m. It covers land more than 500 m away; banks and small hills right beside the road are not counted.

## Data credits

- Map features, roads, and place names: OpenStreetMap contributors, under the Open Database License (ODbL).
- Vector map tiles: Protomaps.
- Terrain elevation: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme accept no liability for its use.
- Terrain around the region: USGS and NOAA, via Mapzen.
- Bicol provincial boundaries: geoBoundaries.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
```
