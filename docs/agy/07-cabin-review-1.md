# 07-cabin, review 1: what it looks like in the browser

I looked at all four vehicles, light and dark. The light geometry, status line, ferry note and README are right; keep
them. The drawing does not do its job yet: at a glance I cannot tell which passengers are in the sun.

You may change `src/cabin/scene.ts`, `src/cabin/CabinView.tsx` and `tests/cabin/*`. Do not start anything that keeps
running. Do not change git history.

1. **Colours are muddy.** Every figure looks brown or olive, because lighting darkens the colours and see-through
   shafts are layered over them. Draw figures with unlit or almost unlit materials so the colour on screen equals the
   `--exposure-1` to `--exposure-5` value: a shaded passenger is clearly teal, a sunny one clearly amber. Keep a little
   shape with a slightly darker side face, not with shadows. Check colour space handling (`SRGBColorSpace`, no tone
   mapping). Seats are one quiet neutral (`--muted`-like), never tinted by exposure.
2. **Too many shafts.** Side faces from every window add up to an orange fog. Draw the bright patches on the floor in
   clear warm yellow, and at most a very faint shaft (opacity about 0.06, no depth write, drawn before the figures). The
   figures must never be tinted by a shaft.
3. **Too small.** The vehicle fills under half of the 220 px box, and the bus is tiny. Fit the camera to the cabin's
   projected bounds with about 14 px of margin, at every angle, by adjusting the zoom after each turn. For the long
   vehicles choose a starting angle that is closer to the side, so the bus runs across the width of the box. Make the box
   260 px high.
4. **Hidden passengers.** The near walls hide people. Draw walls as thin outlines with a very light fill, skip the fill
   on the two walls nearest the viewer, and keep window openings outlined. A sunlit opening gets a thicker amber outline.
5. **"Front" covers the vehicle.** Place the label just outside the front end, never over a figure.
6. **The active seat** is hard to find. Give that figure a thick contrasting outline and a small "You" label above it if
   the passenger chose the seat, or "Best" if it is the suggested one (add a prop for this; pass it from `TripPanel`,
   which you may edit only for that).
7. Dark theme: the cabin outline must be visible against the card (at least 3:1).

Done when `npx vitest run`, `npm run typecheck`, `npm run lint` and `npm run build` pass. Add a test that the camera fit
keeps all eight cabin corners inside the box for every vehicle at 12 angles. I will look again.
