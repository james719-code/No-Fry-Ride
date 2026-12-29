# 09-landing-page: everything below the hero, built from real pictures

The owner said the landing page is "lacking visual, and visuals there are kinda a joke". It uses flat clip-art and heavy
black outlines. Rebuild every section below the hero with real pictures of the product, large and confident.

Another worker is building a new full-screen 3D hero in `src/landing/HeroScene.tsx` and `src/landing/hero/`. Do not touch
those or `sunModel.ts`. You may change: `src/landing/Landing.tsx`, `src/landing/HowItWorksStrip.tsx` (replace or delete),
new files in `src/landing/sections/`, `src/landing/landing.css`, `src/landing/popularTrips.ts` (add fields only), and in
`tests/landing/landing.test.ts` only the "Landing page markup" block. Keep the CSS variables and classes the hero uses now
(`--landing-*`, `landing-display`, `landing-cta`), but you may restyle them.

**Look at your work.** `node scripts/look.mjs / --full` saves `.look/desktop.png` and `.look/phone.png` and exits. Open the
pictures, criticise them honestly, improve, repeat, at least four rounds. Do not start any other server. The old hero will
still show at the top in your copy; ignore it.

## Real pictures, already made (all WebP in `public/landing/`)

- `trip-naga-legazpi`, `trip-daet-naga`, `trip-legazpi-sorsogon`, `trip-naga-caramoan` (1500 x 930): the app's 3D map with
  the route coloured by sun and shade, the vehicle, and the sun's arc.
- `inside-bus` (about 1450 x 960): inside the bus, passengers coloured from shade (teal) to sun (orange).
- `seat-map` : the 3 + 2 seat map with minutes of sun on every seat.

Open them before you design. Use `loading="lazy"`, width and height, and honest alt text. Crop with `object-fit`/
`object-position` so that the route and pins stay visible.

## Sections

1. **Popular trips** (`id="popular-trips"`). The maps are the design: large picture cards, one wide lead (Naga City to Caramoan)
   and three smaller, or another arrangement with clear hierarchy. Route name in large type on or beside the picture, vehicle
   type, one clear action. The whole card is the link from `buildTripUrl`. A gentle picture zoom on hover. No travel times
   or prices.
2. **How it works** (`id="how-it-works"`). Three real moments, told big, alternating or overlapping full-width layouts, not three
   equal cards: "Your route on real roads" (a map crop), "The sun's position minute by minute" (build a real sun path chart for
   Naga on 21 March and 21 December from `sunPosition` in `src/core/sun`: smooth curves, hour marks, labelled in place),
   "Your seat and its windows" (`inside-bus` large with `seat-map` overlapping it). Keep those three headings.
3. **Good to know.** Short and calm: Bicol only, clear sky only, stays on your device. Keep the present sentences: "clouds,
   trees, window tint, or live traffic" and "Nothing you type leaves your device." Travel times are estimates: add that.
4. **Closing band** before the footer: a wide crop of a map or the bus, "Know your seat before you board.", and "Find my seat".
5. **Footer** with the credits as now.

## Look

- Bright tropical daylight: white and very light sky tones as ground, deep sea-blue ink (`#0F1A38`), sea teal and leaf green
  from the maps as support, mango (`#F5B818`) only for actions. One full-colour band at most besides the closing one.
- Remove: black outlines, hard offset shadows, ticket notches and dashed lines, stripes of unrelated colours, numbered 01/02/03
  labels, all-caps labels, cartoon drawings. Soft, tinted shadows and generous radii on pictures instead.
- Type: Bricolage Grotesque for headings, large (up to about 56 px desktop, 34 px phone) and tight; Geist for text at 16 to 18 px.
- Wide layouts up to 1240 px, varied rhythm, no holes, pictures dominate. Phone 375 px: no sideways scroll, 44 px targets, still
  picture-led. All text at least 4.5:1 contrast. The page has one light look in both system themes.
- Motion: only small and optional; nothing hidden until scrolled; respect `prefers-reduced-motion`.
- No new packages, downloads or outside requests. No invented reviews, numbers or claims.

Done when `npx vitest run`, `npm run typecheck`, `npm run lint`, `npm run build` pass and your own latest pictures look like a
finished product site. Report what is still weak.
