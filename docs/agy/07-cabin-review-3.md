# 07-cabin, review 3: the bus is 3 + 2

`VEHICLES.bus` changed after your last brief: a rider confirmed 3 + 2 seats, with one long bench across the back.
`feat/bicol-app` has been merged into your branch, so read `src/core/vehicles.ts` again. You may change `src/cabin/*` and
`tests/cabin/*` only.

- Left of the aisle, three seats share one bench frame; right of the aisle, two. Work this out from the gaps between
  the seats' `x` values, not from ids or a fixed side: the side with three may be swapped later.
- The back row (labels start with "Back bench") is one continuous bench for six, one cushion and one backrest wall to wall,
  with a stitched seam between places. No aisle gap there.
- Seats are 0.385 m apart, so cushions and shoulders must be at most about 0.37 m wide and must not overlap.
- The aisle strip and the overhead rails follow the real aisle, which is now right of the centre line.
- Everything else in review 2 still applies. Rerun all its tests and checks with the new layout.

## What I saw in the browser

Seats, people, colours and the "My seat" toggle work well. Keep them. Fix these:

1. **Lines across the picture in "My seat".** The wireframe of the near walls, their windows and the near overhead rail
   cut across faces. In "My seat", do not draw the two nearest walls, their window frames, or a rail that passes in front
   of a passenger. In the whole view, keep only the thin outer outline of the near walls plus the amber outline of sunlit
   openings.
2. **"Best" looks wrong when that seat is sunny right now.** The best seat is best over the whole trip, so at 8:45 AM it can
   be orange. Change the label to "Best overall". When the active seat is in the sun at this moment, add to the live line:
   "8:45 AM: sun from the left, on this seat now". When it is not: "8:45 AM: sun from the left, this seat is shaded".
   Use `seatExposure` above 0 for "on this seat". Keep "No sun now" and "On the ferry" as they are.
3. **Windows look black in the dark theme.** By day, show a soft sky tone through the far windows in both themes, dimmer
   in dark. At night, dark blue.
4. **The active person is half hidden** by the seat in front. In "My seat", raise the camera a little and start from the
   aisle side of that seat, so the head and torso are clear. Rows between the camera and the seat may fade to about 25%
   opacity, but their people keep their exposure colour.
5. **"Whole bus" leaves empty space** below the bus. Centre it in the box.
