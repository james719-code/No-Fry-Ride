# 07-cabin: see the sun inside the vehicle, ferry note, README

No-Fry Ride tells a passenger in Bicol which seat stays out of the sun. The planner and 3D map work. Your job is a
small 3D cabin view that shows *why* a seat is sunny, a note about ferries, and the README.

## Files you may change

New: `src/cabin/*`, `tests/cabin/*`. Edit: `src/App.tsx` and `src/components/TripPanel.tsx` (mounting only),
`README.md`. Nothing else. Do not start servers or watchers that keep running (`vite`, `vite preview`,
`vitest` without `run`): your session waits for them forever.

## 1. Cabin view

- `src/cabin/CabinView.tsx`, placed in `TripPanel` directly below the seat map. Three.js is loaded with a dynamic
  import, only once a plan exists and the view is near the screen, so the panel stays fast.
- Props: vehicle id, the plan's samples, the active seat id (the chosen seat, else the best), `subscribePlayback` and
  `getExactIndex` from `usePlayback` (pass them down from `App`), and `onSelectSeat`.
- Draw the cabin from `VEHICLES[vehicleId]` in `src/core/vehicles.ts`: floor, low see-through walls, window openings
  as outlined gaps, all seats turned by `facing`, and simple seated figures (head, torso, lap). Leave the roof off so
  people can see in, but the calculation still has a roof: never let light fall through the open top of the drawing.
- Sunlight: get the direction from `sunPosition` and `sunVector` (vehicle frame: x right, y forward, z up). For each
  opening the sun shines through, draw a translucent light shaft and the bright patch where it lands on the floor. Put
  this geometry in a pure, tested module (`src/cabin/light.ts`): input opening, cabin box and sun vector; output the
  patch polygon clipped to the floor, or null when the sun is not on that side or is below the horizon.
- Colour each figure by `seatExposure(vehicle, seat, sunDir)` now, with the five-step scale: use `exposureToStep` from
  `src/map/routeLayer.ts` and the CSS variables `--exposure-1` to `--exposure-5`. The active seat gets a clear outline.
- The view follows playback and the timeline. Update through refs, no React state per frame, and render only when
  something changed. A three-quarter view from behind and above, front of the vehicle away from the viewer, labelled
  "Front"; drag turns it left and right only. Height about 220 px.
- Heading "Inside the jeepney" (or car, van, bus), and one live line such as "8:42 AM: sun from the front right". At
  night: "No sun now". On a ferry: "On the ferry". Update that text at most once a second.
- If WebGL is missing, show nothing: the seat map already has the answer. Dispose everything on unmount. Works in light
  and dark and with `prefers-reduced-motion`.

Tests: sun from the right at 45 degrees gives a patch on the floor to the left of a right-hand window with the correct
corners; sun from the left gives null for a right-hand window; a sun straight overhead gives no patch; below the
horizon gives null; patches never leave the cabin floor.

## 2. Ferry note

If any sample has `ferry: true`, show one line under the trip summary: "Includes a ferry, about 2 h 45 min. Seat times
cover the road part only." Compute the duration from the samples.

## 3. README

Plain English, short: what it does; how to run it (`npm install`, then the data build in `data/README.md`, then
`npm run dev`); how the answer is worked out, in five lines; limits (Bicol only, clear sky, no trees, buildings or
tint, no live traffic, assumed vehicle layouts, terrain is coarse); data credits (OpenStreetMap contributors under
ODbL, Protomaps, terrain from USGS and NOAA through Mapzen, geoBoundaries); checks (`npm test`, `npm run typecheck`,
`npm run lint`, `npm run build`). No badges, no emoji.

## Done when

`npx vitest run`, `npm run typecheck`, `npm run lint` and `npm run build` pass. I will judge it in the browser on
desktop and phone, light and dark, for all four vehicles. Report honestly what you could not check.
