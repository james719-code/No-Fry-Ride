# Road file: `public/map/roads.bin`

Little-endian. Written by `data/build-roads.mjs`, read by `src/core/roads.ts`.

1. `uint32` byte length H of the header.
2. H bytes of UTF-8 JSON: `{ version: 1, nodes, edges, points, restrictions }` (counts), padded with spaces so 4 + H is a multiple of 4.
3. Arrays, in this order, with no gaps:

| Array | Type | Length | Meaning |
|---|---|---|---|
| nodeLng, nodeLat | Int32 | nodes each | degrees x 1e6 |
| edgeFrom, edgeTo | Uint32 | edges each | node index |
| edgePointStart | Uint32 | edges + 1 | range of this edge's shape in point arrays |
| edgeLength | Uint32 | edges | decimetres |
| edgeDuration | Uint32 | edges | tenths of a second, free-flowing |
| pointLng, pointLat | Int32 | points each | full edge shape INCLUDING both end nodes, in from-to order |
| restriction | Uint32 | 3 x restrictions | banned turn: edge in, node, edge out |
| edgeFlags | Uint8 | edges | bit 0 travel from-to allowed, bit 1 travel to-from allowed, bit 2 ferry |

Nodes are junctions and dead ends only. Each road piece is stored once, not once per direction.
