# 01 Core: sun, samples, vehicles, exposure

Goal: implement the pure calculation code so that every test in `tests/core/` passes. No DOM, no React.

## Files you may create
`src/core/sun.ts`, `src/core/samples.ts`, `src/core/vehicles.ts`, `src/core/exposure.ts`.
Do not change `src/core/types.ts` or any test.

## Interfaces
```ts
// sun.ts
sunPosition(timeMs: number, lng: number, lat: number): SunPosition   // wraps suncalc 2.x getPosition
sunVector(sun: SunPosition, heading: number): Vec3                   // unit vector TOWARD the sun in the vehicle frame
// samples.ts
buildSamples(route: Route, departMs: number, traffic: number): Sample[]
// vehicles.ts
VEHICLES: Record<VehicleId, Vehicle>
// exposure.ts
seatExposure(vehicle: Vehicle, seat: Seat, sunDir: Vec3): number     // 0..1
analyseTrip(vehicle: Vehicle, samples: Sample[], openSky?: number[]): TripResult  // openSky: 1 = clear, 0 = shaded, per sample
```

## Rules
- suncalc 2.x returns degrees, azimuth clockwise from north. Read `node_modules/suncalc` to confirm; do not assume 1.x radians.
- Samples never span two route segments. Split long segments evenly so each part is at most 15 s after the traffic factor. Traffic does not apply to ferry segments. A zero-length segment with time keeps its time and borrows the next usable heading (or the previous one).
- Short consecutive segments are NOT merged.
- Exposure: test three body points per passenger: head (z 1.1), torso (z 0.75) and lap (z 0.5, moved 0.3 m in the direction the passenger faces). Heights are above the cabin floor. From each point cast a ray toward the sun and find where it leaves the cabin box. Leaving through the roof is shade. Leaving through a side is sun only if the exit point is inside an opening on that face. Exposure = lit points / 3. Sun at or below the horizon = 0.
- Vehicles are realistic for the Philippines, dimensions in metres, driver front left:
  - car: sedan, 5 seats, windscreen, rear window, two side windows each side with a pillar between.
  - van: Toyota HiAce commuter style, about 14 seats, windows along both sides.
  - jeepney: driver and two passengers in front facing forward; two long benches along the sides facing inward (left bench facing 90, right bench facing 270); long open windows on both sides; open back.
  - bus: 2+2 provincial bus, about 45 to 49 seats, large windows, windscreen.
- Seat ids short and stable (e.g. `1A`); labels a passenger understands (e.g. "Row 3, left window").
- `sunMinutes` counts samples where exposure x openSky > 0; `weightedMinutes` sums exposure x openSky x minutes. Ferry samples add nothing, and are not in roadMinutes.
- `seatMatters`: (max - min of weightedMinutes over passenger seats) >= 5% of roadMinutes, and roadMinutes > 0.
- Compute the sun vector once per sample, not once per seat.

## Done when
`npx vitest run tests/core`, `npm run typecheck` and `npm run lint` all pass. If a test looks wrong, say so in your report; do not work around it.
