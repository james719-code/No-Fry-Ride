# 07-cabin, review 2: make the bus feel like a real Bicol bus

The cabin view is clear now, but the bus still looks like boxes in a glass tank. The person who asked for this app rides
the Florencia and MRR buses (Naga to Caramoan) and JC Liner (Naga to Lagonoy). I looked at photos of them: ordinary,
open-window buses; red padded high-back seats; about eleven narrow sliding windows on each side with slim body-coloured
posts between them; a folding door at the front right, left open, with steps; a big one-piece windscreen; a painted metal
body, light grey or white, with a red stripe below the windows. `VEHICLES.bus` already has the new windows and the door
opening (the `right` opening whose `bottom` is below 0.3). Read it; do not change it.

You may change `src/cabin/*` and `tests/cabin/*` only. Do not start anything that keeps running. Do not change git
history. No downloads, textures, logos or brand names: build everything from simple shapes in code.

## Bus interior

1. **Seats.** Replace the blocks with real bus seats: a rounded cushion, a tall slightly reclined backrest with rounded top
   corners, a separate headrest pad, thin metal legs, and a grab handle on the aisle-side top corner. Red upholstery
   (about `#B3262E` light, `#A93840` dark) with darker side faces. Pairs of seats share one bench frame with a small gap
   between backrests. The last row is one continuous five-seat bench. Turn by `facing` as now.
2. **People.** Rounded head, shoulders, torso and bent legs seated on the cushion, not floating or sunk. The exposure
   colour must stay the strongest colour in the picture and equal `--exposure-1` to `--exposure-5`: keep them unlit or
   nearly so. The red seat must not be mistaken for "sun": if they compete, make the seat red deeper, not the people paler.
3. **Body.** Side walls up to the window sill are solid painted panels with a red stripe, inside and out, on the two walls
   farthest from the viewer. The two nearest walls stay see-through (thin outline, faint sill line), so nobody is hidden.
   Slim posts between windows, a rail above them, and a sliding-window divider in the middle of each window.
4. **Floor and fittings.** Darker aisle strip with ribs, two overhead grab rails running along the aisle on slim brackets,
   a luggage rack line above the far windows only, a driver's area with dashboard, large steering wheel, gear lever and an
   engine cover, and at the front right door two steps down with a vertical yellow grab pole. The doorway is an open gap.
5. **Light.** Keep the yellow floor patches and very faint shafts. Light through the open door lands on the floor too.
   Fittings must not block or change the light calculation.

## Closer look

The bus is 11 m long, so people are tiny. Add a zoom for the bus, van and jeepney: a small two-option toggle in the
header row, "Whole bus" and "My seat" (use the vehicle's name). "My seat" moves the camera close to the active seat and
shows about three rows around it, the person at least 70 px tall in a 340 px wide box; when another seat is chosen, the
camera eases to it (jump when `prefers-reduced-motion`). Dragging still turns the view, around that seat. Default:
"My seat" for the bus, "Whole ..." for the others. The car has no toggle. Use the existing `ToggleGroup`
from `@/components/ui/toggle-group`; 44 px tall touch targets on phones. The "Front" label shows only when the front end is
in view; in "My seat", show a small arrow with "Front" at the edge that points toward the front.

## Other vehicles

Give the van and car the same better seats and people in a quiet grey upholstery. Jeepney: two long padded benches in
red vinyl facing each other, a long ceiling grab rail on each side, and an open rear entrance with a step.

## Limits

Merge or instance geometry: at most 60 draw calls for the bus, and render only when something changed. Dispose
everything. Light and dark themes both look right. Phone width 375.

## Done when

`npx vitest run`, `npm run typecheck`, `npm run lint` and `npm run build` pass, with new tests: in "My seat" the active
seat's head and lap are inside the box for every seat of every vehicle at 12 angles; seat geometry sits on the floor and
stays inside the cabin; no exposure colour equals the upholstery colour. Report honestly what you could not check. I will
look at it in the browser.
