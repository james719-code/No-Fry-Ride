# 04 Routing in the browser

Goal: fastest-route search over the Bicol road file, plus the web worker that plans a whole trip. Every test in `tests/core/routing.test.ts` must pass.

## Files you may create
`src/core/roads.ts`, `src/core/routing.ts`, `src/workers/trip.worker.ts`, `src/services/planner.ts`, `scripts/compare-osrm.mjs`.
Do not change tests, `src/core/types.ts` or `src/core/api.ts`.

## Interfaces
```ts
// roads.ts: file format in docs/agy/road-file.md
interface RoadGraph { nodeLng, nodeLat: Int32Array; edgeFrom, edgeTo, edgePointStart, edgeLength, edgeDuration: Uint32Array; pointLng, pointLat: Int32Array; restrictions: Uint32Array; edgeFlags: Uint8Array }
parseRoads(buffer: ArrayBuffer): RoadGraph      // throws on anything that is not a valid version 1 file
// routing.ts
createRouter(graph: RoadGraph): { route(from: LngLat, to: LngLat): Route }   // throws TripError
// planner.ts
createWorkerPlanner(): Planner                  // talks to trip.worker.ts; later requests do not break earlier ones
```

## Rules
- Search over directed edges (edge + direction), not nodes, so banned turns work. A* with a straight-line lower bound at the graph's fastest speed, binary heap, typed arrays. No U-turn at a junction unless it is a dead end.
- Snap start and end to the nearest non-ferry road using a grid index, and cut the first and last road at the snapped point. Farther than 5 km from any road is `outside-bicol`. Start and end within 20 m of each other is `same-place`.
- If the nearest road cannot reach the destination (for example a disconnected fragment), try the next nearest roads within 500 m before giving `no-route`.
- Durations are shared along an edge by length. Do not emit zero-length duplicate points.
- Worker: load `/map/roads.bin` once, check the response is not HTML, plan with buildSamples and analyseTrip. Errors cross the worker boundary by code and come back as TripError; a failed download is `data-missing` and is retried on the next request.
- `scripts/compare-osrm.mjs`: 20 trips between Bicol town centres in all six provinces, including Naga-Legazpi, Naga-Goa, Daet-Naga, Legazpi-Sorsogon. One OSRM request at a time, 1 s apart, results cached in `.agy/osrm-cache.json`. Print distance and time from both, and percentage differences. Do not run it; the orchestrator will.

## Done when
`npx vitest run tests/core/routing.test.ts`, typecheck and lint pass.
