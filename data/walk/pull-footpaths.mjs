import path from 'node:path'
import { BICOL_BOUNDS, fetchOverpassBoxes, splitBounds } from '../lib/overpass.mjs'

/** Paths only walkers use. The other streets are already in `data/raw/roads/`. */
await fetchOverpassBoxes({
  cacheDir: path.resolve('data/raw/footpaths'),
  boxes: splitBounds(BICOL_BOUNDS, 2, 3),
  buildQuery: (bbox) => `[out:json][timeout:180];
(way["highway"~"^(footway|path|pedestrian|steps|cycleway)$"](${bbox}););
(._;>;);
out body;`,
  label: 'footpaths',
})
