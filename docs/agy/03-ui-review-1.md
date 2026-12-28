# Interface review 1: from looking at the running app

I used the app in a browser at 1280x900 and 375x812, light and dark, with all vehicles. It works, but the answer is hidden under a form. A passenger on a roadside should see where to sit within a second. Fix the points below.

You own `src/components/**` (not `ui/`, not `Timeline.tsx`), `src/index.css`, `src/hooks/useTrip.ts`, `tests/ui/**`. Another worker is changing `src/App.tsx` to mount the map and timeline: move everything inside `<aside>` into a new `src/components/TripPanel.tsx` and otherwise touch only the layout classes in `App.tsx`.

## 1. The answer leads
- Once there is a plan, the verdict is the first thing in the panel, above the form, as one solid block of colour: `--shade` family when the advice is good news or the chosen seat is shady, `--sun` family when the chosen seat is much sunnier than the best. Text contrast at least 4.5:1.
- Headline in the display font (below), about 30 px on desktop and 26 px on phones. Detail line under it at 15 to 16 px.
- After planning, the form folds to a two-line summary: `Naga City to Legazpi City` and `Tue 29 Dec, 7:30 AM · Bus · light traffic`, with an Edit button that opens it again. Before planning, the form is open and there is no verdict.
- Phone: map 38% of the height, then the verdict, both visible with no scrolling. Put the app name in a small bar over the map on phones, not in the panel.

## 2. Advice a person can use
"Best seat: row 4, left aisle (0 min)" picks one of ten tied seats. Seats are often taken, so give the side first. Add a pure function `seatAdvice(result, vehicle)` with tests:
- Average `weightedMinutes` of passenger seats with x < -0.2 and with x > 0.2. If they differ by at least 5% of `roadMinutes`, headline `Sit on the right.` or `Sit on the left.`
- Otherwise, if seats still differ (`seatMatters`), compare the front third and back third by y the same way: `Sit near the back.` or `Sit near the front.` If neither differs, headline is the best seat's label.
- Good seats: every passenger seat within 2% of `roadMinutes` of the lowest weightedMinutes. Detail for a bus, van or jeepney: `Best from row 5 back. No sun on this trip.` when the good seats on the advised side form a run of rows to the back; otherwise name up to two good seats, preferring window seats on the advised side. Say `about 12 of 118 min in the sun` when it is not zero. Never print `(0 min)`.
- Seat chosen: headline is about that seat: `Row 2, left window: 41 min in the sun.` then `Sit on the right instead: about 5 min.` A chosen seat among the good seats: `Good pick.` then its minutes.
- Mark every good seat on the seat map, not just one.
- Keep the night, "any seat" and error wording.

## 3. A form half as tall
- From and To share one bordered block with a hairline between them, labels inside each row at the left, and the swap button on the right edge.
- Date and time on one row, no caption above except a short `Leaving`; keep "Philippine time" as small text only when the browser is in another time zone.
- Vehicle and traffic as segmented controls. Traffic becomes three choices: Light (1), Moderate (1.4), Heavy (2). Remove the slider.
- The form fits in 300 px of height on desktop.

## 4. Seat map
- Minutes as a plain number on each seat (`41`, not `41m`, which reads as metres); the legend says `Minutes in the sun`.
- Squeeze distance along the vehicle so rows sit about 8 px apart. Aim for a whole bus in about 520 px and a car in about 260 px. Seat targets stay at least 44 px on phones.
- Shape seats like seats: rounded back, slightly narrower front, facing the right way. Draw the bonnet line or windscreen so the front is obvious, a jeepney's open back, and a bus or van door on the right side.
- Replace `DRV` with the steering wheel alone. Move the hint `Click or use arrow keys` to screen readers only; show `Tap a seat to check it` until one is chosen.
- The middle of the sun-shade scale is a muddy beige that disappears on the light panel. Use a clear pale yellow between teal and amber, and give every seat a visible outline.

## 5. Character and polish
- Display font: `@fontsource-variable/bricolage-grotesque` (installed), for the app name and verdict headline only. Geist for the rest.
- Dark mode: set `color-scheme: dark` so the scrollbar and the date and time icons are right (scrollbar is white and the icons nearly black now). Thin scrollbar in both modes.
- The selected vehicle should not be the strongest thing on the screen; the verdict should. Use a quieter selected style.
- Animate only the verdict change and seat colours, under 200 ms, and not with reduced motion.

## Done when
All tests in `tests/ui` and `tests/core` pass, plus new ones for `seatAdvice` (bus with a sunny left side, seats tied at zero, front-to-back case, chosen seat good and bad, night). Typecheck, lint and `npm run build` pass.

## 6. Opening the planner from the landing page
The planner now lives at `/plan/` (`plan/index.html`) and a landing page at `/` (another worker owns `index.html` and `src/landing/`). Read `?from=Naga City&to=Legazpi City&vehicle=bus` once places have loaded: match the exact town name first, ignore unknown names, and plan straight away when both match. The app name in the panel links back to `/`.
