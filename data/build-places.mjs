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
import { buildPlacesList } from './lib/places.mjs'

/**
 * Build the Overpass QL query for named places and POIs in one bounding box (`out center`).
 * @param {string} bbox `south,west,north,east`
 */
export function buildPlacesOverpassQuery(bbox) {
  return `[out:json][timeout:180];
(
  nwr["name"]["place"~"^(village|hamlet|suburb|quarter|neighbourhood)$"](${bbox});
  nwr["name"]["amenity"~"^(bus_station|ferry_terminal|marketplace|hospital|university|college|school|townhall)$"](${bbox});
  nwr["name"]["aeroway"~"^(aerodrome|terminal)$"](${bbox});
  nwr["name"]["shop"="mall"](${bbox});
  nwr["name"]["tourism"~"^(hotel|resort|attraction|viewpoint|museum)$"](${bbox});
  nwr["name"]["natural"="beach"](${bbox});
);
out center;`
}

/**
 * Fetch Bicol named OSM places from Overpass (cached in `data/raw/places/`),
 * merge with the 114 Bicol cities and towns, and write `public/map/places.json`.
 */
export async function buildPlaces(options = {}) {
  const provincesPath = options.provincesPath ?? path.resolve('data/source/provinces.geojson')
  const placesSourcePath = options.placesSourcePath ?? path.resolve('data/source/places.json')
  const munisSourcePath = options.munisSourcePath ?? path.resolve('data/source/municipalities.json')
  const cacheDir = options.cacheDir ?? path.resolve('data/raw/places')
  const outPath = options.outPath ?? path.resolve('public/map/places.json')

  const t0 = performance.now()
  const provinces = JSON.parse(fs.readFileSync(provincesPath, 'utf8'))
  const sourcePlaces = JSON.parse(fs.readFileSync(placesSourcePath, 'utf8'))
  const sourceMunicipalities = JSON.parse(fs.readFileSync(munisSourcePath, 'utf8'))
  const regionIndex = createRegionIndex(provinces)

  const boxes = splitBounds(BICOL_BOUNDS, 2, 3)
  const responses = await fetchOverpassBoxes({
    cacheDir,
    boxes,
    buildQuery: buildPlacesOverpassQuery,
    label: 'places',
  })

  const osmElements = deduplicateOverpassElements(responses)
  const places = buildPlacesList({
    sourcePlaces,
    sourceMunicipalities,
    osmElements,
    regionIndex,
  })

  const json = JSON.stringify(places)
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, json, 'utf8')

  const byteLength = Buffer.byteLength(json, 'utf8')
  const elapsedS = ((performance.now() - t0) / 1000).toFixed(2)
  console.log(
    `Places built: ${places.length} entries, ${(byteLength / 1024).toFixed(1)} KB in ${elapsedS}s`,
  )
  return { count: places.length, byteLength, outPath }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  buildPlaces().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
