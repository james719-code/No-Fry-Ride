# 08-hero: a real 3D hero for the landing page

The owner said the current landing visuals "are kinda a joke": a flat cartoon jeepney with clip-art palms. Replace the
hero (`src/landing/HeroScene.tsx`) with a cinematic, full-screen, real-time 3D scene that people want to touch.

Another worker is rebuilding the rest of the page (`Landing.tsx`, `HowItWorksStrip.tsx`, `landing.css`). Do not touch
those. You may change: `src/landing/HeroScene.tsx`, new files in `src/landing/hero/`, `src/landing/sunModel.ts`,
`tests/landing/hero.test.ts` (new), and in `tests/landing/landing.test.ts` only the "sky band" block and tests that name
the jeepney. Keep the exports `HeroScene` and those other files import. You may import from `src/cabin/geometry.ts` and
`src/core/*` but not change them. Put hero styles in `src/landing/hero/hero.css`.

**Look at your work.** `node scripts/look.mjs / --wait 5000` saves `.look/desktop.png` and `.look/phone.png` and exits.
Open the pictures, criticise them honestly, improve, repeat, at least four rounds. `/?t=6.5`, `/?t=12`, `/?t=17` must set
the starting time (hours) so that you can check dawn, noon and late afternoon. Do not start any other server.

## The scene

- An ordinary Bicol provincial bus (`VEHICLES.bus`, 11.4 m, 3 + 2 seats) on a two-lane provincial road, seen from a low
  three-quarter angle, filling about half the width on desktop. Behind it: rice fields, coconut palms, and Mayon.
- **Mayon is real.** `public/landing/mayon.bin` holds 192 x 192 heights (Uint16 little-endian, metres, north row first)
  for 26 km around the summit. Build the mountain from it with smooth normals, at most 1.3 times vertical exaggeration,
  far enough to feel huge and hazy, with the summit clear of the headline and of the bus. Forest green low slopes, brown
  grey ash gullies near the top (blend by height and slope), a thin soft cloud at the summit.
- **The bus** is a believable vehicle, not a box: rounded front with a big raked one-piece windscreen, black surround,
  destination board above it ("CARAMOAN"), headlights, bumper, mirrors, wheel arches, real wheels with hubs, one narrow
  window per row with slim posts, folding door at the front right, white and light grey body with a red sweep along the
  side. No company names or logos. The roof and the upper wall on the viewer's side are cut away (clean cut edge) so that
  the seats and passengers can be seen; reuse `buildVehicleInterior` / `buildSeatedPersonGeometry` if they fit.
- Passengers are coloured by `seatExposure` for the current sun: the five steps `--exposure-1..5`, teal in shade to
  orange in sun.
- Set dressing that makes the place: paddy fields with water that reflects the sky colour and low mud banks, instanced
  rice tufts, varied coconut palms with drooping curved fronds (geometry, not flat cards), roadside grass, a nipa hut or two,
  electric poles with sagging wires, distant tree line, white road-edge lines and a dashed yellow centre line.

## Light, the point of the whole app

- The sun is at its true place for Naga on 21 March (`sunModel.ts`), relative to the bus heading. A directional light with
  soft shadows comes from there: light falls through the real window openings and lands on seats and floor. The roof still
  blocks light although it is drawn cut away (use an invisible shadow caster).
- Physically based materials, ACES tone mapping, sRGB output, hemisphere light, height fog for aerial depth. Sky is a
  gradient dome with a glow around the sun: warm peach at dawn, clear blue by day, deep gold and violet at dusk, soft
  procedural clouds. Gradients are welcome; the old "no gradients" rule is gone. It must feel like a tropical morning,
  warm and saturated, not grey.
- A slow drive: road, fields and palms move past, wheels turn, the camera drifts slightly with the pointer.

## Interface over the scene

- Top left: brand badge "No-Fry Ride"; top right links "Popular trips" (#popular-trips), "How it works" (#how-it-works),
  "Plan a trip" (/plan/). Keep `<nav aria-label="Site">`.
- Headline "Sit on the shady side." (h1), "Pick your trip in Bicol and see which seat stays out of the sun.", and a
  strong "Find my seat" link to `/plan/`. Text must keep 4.5:1 contrast at every hour: use a soft sky-coloured scrim, not a
  box. Desktop: text at the left over the sky; phone: text at the top, bus in the lower half.
- Along the bottom, one slim glass bar over the scene: a time slider 6 AM to 6 PM ("Move the sun"), a two-way toggle
  "Driving north / Driving south", and the live line, e.g. "8 AM, driving north: sit on the left." The slider can be
  used by keyboard and touch. No other text, labels, legends, badges or numbers.
- On load, the sun eases from 6:30 to 8 AM in about 3 seconds, then rests.

## Quality limits

- Server-rendered markup has the headline, copy, links and "8 AM, driving north: sit on the left." (tests render to a string).
- Three.js is loaded with a dynamic import. Until it is ready, and if WebGL is missing, show a gradient sky with a Mayon
  silhouette made from the same height data (an inline SVG path is fine), then fade the scene in.
- Hero height: 100svh, between 640 and 960 px. Pixel ratio at most 1.75. Instanced or merged geometry, at most 150 draw
  calls. Pause when off screen or the tab is hidden. With `prefers-reduced-motion`: no driving, no drift, no intro.
  Phones: fewer palms and tufts, 1024 shadow map. Dispose everything on unmount.
- No downloads, no new packages, no external requests.

Done when `npx vitest run`, `npm run typecheck`, `npm run lint`, `npm run build` pass, and your own latest pictures at dawn,
8 AM, noon and dusk look like a scene from a polished animated film, not a diagram. Report what is still weak.
