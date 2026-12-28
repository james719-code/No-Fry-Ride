# 06 Landing page

Goal: a colourful first page at `/` that makes people smile, shows the idea in five seconds, and sends them to `/plan/`.

## Files you may create or change
`src/landing/**`, `index.html` (title, description, theme colour), `public/favicon.svg`, `tests/landing/**`. Nothing else. React 19, Tailwind 4, shadcn components in `src/components/ui`. Add no packages. Display font: `@fontsource-variable/bricolage-grotesque`; body font: Geist (already set up).

## The idea: a painted-jeepney poster you can play with
Philippine jeepneys are hand-painted in loud flat colour. Make the page feel like a screen-printed travel poster in that spirit: large flat shapes, crisp edges, thick confident lettering. Colours, defined once as CSS variables under `.landing`: cobalt, mango yellow, chili red, leaf green, hibiscus pink, warm cream, deep night blue. Use several at full strength in large areas. No gradients (build skies from flat bands), no glass, no emoji, no stock-style blobs, no rows of identical icon cards.

### Hero (fills the first screen)
An SVG scene drawn in code: Mayon's cone, rice fields, coconut palms, a road, and a big side-on painted jeepney with its long window openings and passengers on the benches.
- **The visitor can drag the sun** across the sky (pointer, touch, and arrow keys on a labelled slider, 6 AM to 6 PM). As it moves, the flat sky bands change from dawn pink to cobalt noon to a hot sunset, shadows swing round, and the passengers' seats turn from shade colour to sun colour.
- The seat colours are real: call `seatExposure(VEHICLES.jeepney, seat, sunVector(sunPosition(...), heading))` from `src/core` for Naga on 21 March, with a "driving north / driving south" switch. A short live line says what it means, for example `8 AM, driving north: sit on the left.` Work it out from the average exposure of the left and right benches; when they are about equal, say `either side`.
- Until touched, the sun drifts slowly by itself. Stop for good once the visitor takes over, and never move with reduced motion set.
- Headline: `Sit on the shady side.` Sub-line: `Pick your trip in Bicol and see which seat stays out of the sun.` Main button: `Find my seat`, to `/plan/`.

### Below the hero (short)
1. **Popular trips**: four big coloured ticket-style links, each opening the planner filled in, e.g. `/plan/?from=Naga City&to=Legazpi City&vehicle=bus` (URL-encode). Also Daet to Naga City (van), Legazpi City to Sorsogon City (jeepney), Naga City to Goa (van). Use names exactly as in `data/source/places.json` and `municipalities.json`. Do not print travel times or prices.
2. **How it works**, three steps in one illustrated strip: your route on real roads, the sun's position minute by minute, your seat and its windows.
3. **Good to know**: Bicol only; no clouds, trees, window tint or live traffic; nothing you type leaves your device.
4. Footer: credits for OpenStreetMap contributors, Protomaps, Mapzen/USGS/NOAA terrain, geoBoundaries.

Invent nothing: no user counts, reviews, awards or logos.

## Quality bar
- Good at 375, 768 and 1280 px wide, and on a 667 px tall phone the headline, button and jeepney all show without scrolling. No sideways scrolling.
- Text contrast at least 4.5:1 on every sky band. Real headings, visible focus, 44 px targets.
- Does not load MapLibre, Three.js or map data. Page script under 150 KB gzipped.
- Always looks this way; it does not change for dark mode.

## Done when
Tests cover the advice line (8 AM north = left, 8 AM south = right, noon = either side) and the ticket links. Typecheck, lint and build pass.
