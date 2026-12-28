import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRegionIndex } from './lib/geo.mjs'
import {
  BICOL_BOUNDS,
  deduplicateOverpassElements,
  fetchOverpassBoxes,
  splitBounds,
} from './lib/overpass.mjs'
import { buildRoadGraph, encodeRoads } from './lib/roads.mjs'

const HIGHWAY_REGEX =
  '^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^unclassified$|^residential$|^living_street$|^service$|^track$'

/**
 * Build the Overpass QL query for one bounding box of Bicol roads, ferries, and turn restrictions.
 * @param {string} bbox `south,west,north,east`
 */
export function buildRoadsOverpassQuery(bbox) {
  return `[out:json][timeout:180];
(
  way["highway"~"${HIGHWAY_REGEX}"](${bbox});
  way["route"="ferry"](${bbox});
  relation["type"="restriction"](${bbox});
);
(._;>;);
out body;`
}

/**
 * Fetch Bicol road/ferry/restriction data from Overpass (cached in `data/raw/roads/`)
 * and write `public/map/roads.bin`.
 */
export async function buildRoads(options = {}) {
  const provincesPath = options.provincesPath ?? path.resolve('data/source/provinces.geojson')
  const cacheDir = options.cacheDir ?? path.resolve('data/raw/roads')
  const outPath = options.outPath ?? path.resolve('public/map/roads.bin')

  const t0 = performance.now()
  const provinces = JSON.parse(fs.readFileSync(provincesPath, 'utf8'))
  const regionIndex = createRegionIndex(provinces)

  const boxes = splitBounds(BICOL_BOUNDS, 2, 3)
  const responses = await fetchOverpassBoxes({
    cacheDir,
    boxes,
    buildQuery: buildRoadsOverpassQuery,
    label: 'roads',
  })

  const elements = deduplicateOverpassElements(responses)
  const { graph, stats } = buildRoadGraph(elements, { regionIndex })
  const buffer = encodeRoads(graph)

  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, Buffer.from(buffer))

  const elapsedS = ((performance.now() - t0) / 1000).toFixed(2)
  console.log(
    `Roads built: ${stats.nodes} nodes, ${stats.edges} edges, ${stats.points} points, ${stats.restrictions} restrictions ` +
      `(ferries joined: ${stats.ferriesJoined}, dropped fragments: ${stats.droppedComponents}), ` +
      `${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB in ${elapsedS}s`,
  )
  return { stats, byteLength: buffer.byteLength, outPath }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  buildRoads().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
