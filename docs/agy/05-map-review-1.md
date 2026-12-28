# 05-map, review 1: what the running map looks like

I opened your branch in a browser with real Bicol tiles and terrain. The map, terrain, route, vehicle and sun
all work, and the sun direction is right. Your branch now also contains the redesigned planner (`TripPanel`),
so read the current files before editing. Do not run git commands that change history.

You may edit: `src/map/*`, `src/components/Timeline.tsx`, `src/hooks/usePlayback.ts`, `tests/map/*`, and only the
map area (`<main>`) of `src/App.tsx`. Do not edit other components, `src/index.css`, `src/core`, or other tests.

Already fixed, keep it: MapLibre's worker is set with `setWorkerUrl` from a `?worker&url` import. A map click only
fills an empty place.

## Fix, most important first

1. **The map never leaves "Loading map..." until every tile has arrived.** The overlay stayed for over 10 s on top
   of a map that was already drawn, and the route, vehicle and sun were missing the whole time. Attach the overlay
   layers and mark the map ready as soon as the style is loaded (`style.load`), not on `load`. Fitting to the route
   must also work then.

2. **Shade and sun colours turn to mud.** Mixing teal and orange in RGB gives olive green, so a sunny route looks
   shaded. Use the planner's five-step scale instead: `--exposure-1` (shade) to `--exposure-5` (sun) in
   `src/index.css`. Export one pure function that maps an exposure (0 to 1) to a step 1 to 5, using the same cut
   points as the seat map (see `src/components/seatMapUtils.ts` and import from there if it fits), and use it for both
   the route and the timeline strip. Read the CSS variables again when the theme changes. Adjacent samples in the
   same step stay one segment. Update the tests that expected RGB mixing.

3. **The label contradicts the strip.** It says "In sun" for any exposure above 0. Use three labels that follow the
   steps: step 1 "Shade", steps 2 and 3 "Partly in sun", steps 4 and 5 "In sun"; the dot uses the step's colour.
   Exactly 0 is always "Shade", and "Ferry" stays.

4. **Too pale.** The owner wants a colourful product. Give the map a clear tropical palette while keeping labels easy
   to read: a real turquoise sea, fresh green land and deeper green forest, warm cream towns, warm roads with the main
   highway clearly visible, stronger hillshade so Mayon and Isarog stand out, and a sky with a soft horizon at high
   pitch. The dark theme needs the same character: deep teal-blue sea and dark green land, not grey. The route must
   still be the strongest thing on the map: about 6 px with a contrasting casing.

5. **The vehicle is a dark lump.** Give each type a bright body that stands out from the map in both themes, with a
   light roof and dark windows: car coral red, van white with a teal band, bus yellow with a red band, jeepney with
   chrome body, red roof rack and colourful side stripes. Draw it at about 64 px long on screen instead of 40. It
   must not cover the start marker's label.

6. **The sun drawing is thin.** WebGL draws lines 1 px wide. Build the day arc and the ray as thin tubes or
   camera-facing ribbons, about 3 px and 4 px on screen. The ray should fade from the sun toward the vehicle, and the
   sun should be bright with a soft glow. Hour ticks can become small dots.

7. **Double town names.** "Daraga" and "Tabaco" each appear twice next to the endpoints. Show the endpoints as clear
   A and B pins with their name, and stop the base map's place label from drawing under them (filter that name out of
   the place layers while a trip is shown).

8. **Phones.** At 375 px wide the timeline and credits cover almost half of the map. Below 768 px: hide the zoom
   buttons (keep pinch), make the timeline one slim row (44 px play button, the slider, and time plus label on one
   line), and use MapLibre's compact credits button. Credits must stay reachable and never sit under the timeline.
   Fit the route into the space that remains. On all sizes, style the credits and map buttons for the dark theme (now
   white boxes, and unreadable grey text).

9. **Time format.** The planner shows "7:45 AM", the timeline "07:45 PHT". Use "7:45 AM" in both places.

Honour `prefers-reduced-motion`, and keep the frame loop free of React state updates and new allocations.

## Done when

`npx vitest run`, `npm run typecheck`, `npm run lint` and `npm run build` pass. I will look at it again in the
browser: desktop and phone, light and dark, each vehicle. Report honestly what you could not check.
