// Compares local Bicol routing (public/map/roads.bin) against the public OSRM demo server
// across 20 trips spanning all six Bicol provinces. Caches OSRM responses in .agy/osrm-cache.json.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseRoads } from '../src/core/roads.ts'
import { createRouter } from '../src/core/routing.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROADS_PATH = path.join(ROOT, 'public', 'map', 'roads.bin')
const CACHE_PATH = path.join(ROOT, '.agy', 'osrm-cache.json')
const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving'
const REQUEST_GAP_MS = 1000

/** Town and city centres from data/source/places.json and data/source/municipalities.json. */
const TOWNS = {
  // Camarines Norte
  Daet: [122.9553, 14.1122],
  'Jose Panganiban': [122.6917, 14.2906],
  'Santa Elena': [122.38246, 14.17023],
  Labo: [122.8303, 14.1532],
  // Camarines Sur
  Naga: [123.18139, 13.61917],
  Goa: [123.4892, 13.6978],
  Iriga: [123.4115, 13.4324],
  Calabanga: [123.2087, 13.7068],
  Caramoan: [123.8631, 13.7707],
  Sipocot: [122.9762, 13.768],
  // Albay
  Legazpi: [123.74073, 13.14125],
  Tabaco: [123.73361, 13.35861],
  Ligao: [123.55, 13.23333],
  'Pio Duran': [123.44496, 13.02928],
  // Sorsogon
  Sorsogon: [123.99333, 12.97389],
  Donsol: [123.5949, 12.9055],
  Matnog: [124.0875, 12.5878],
  Bulan: [123.875, 12.67139],
  // Catanduanes
  Virac: [124.2374, 13.5848],
  Pandan: [124.1694, 14.0453],
  Viga: [124.3091, 13.8719],
  // Masbate
  'Masbate City': [123.62494, 12.37169],
  Cataingan: [123.992, 12.003],
  Aroroy: [123.3977, 12.5111],
}

const TRIPS = [
  ['Naga', 'Legazpi'],
  ['Naga', 'Goa'],
  ['Daet', 'Naga'],
  ['Legazpi', 'Sorsogon'],
  ['Daet', 'Jose Panganiban'],
  ['Daet', 'Santa Elena'],
  ['Labo', 'Sipocot'],
  ['Naga', 'Iriga'],
  ['Naga', 'Calabanga'],
  ['Naga', 'Caramoan'],
  ['Iriga', 'Legazpi'],
  ['Legazpi', 'Tabaco'],
  ['Ligao', 'Pio Duran'],
  ['Legazpi', 'Donsol'],
  ['Sorsogon', 'Matnog'],
  ['Sorsogon', 'Bulan'],
  ['Virac', 'Pandan'],
  ['Virac', 'Viga'],
  ['Masbate City', 'Cataingan'],
  ['Masbate City', 'Aroroy'],
]

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function loadCache() {
  if (!fs.existsSync(CACHE_PATH)) return {}
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'))
  } catch {
    return {}
  }
}

function saveCache(cache) {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true })
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2) + '\n')
}

async function fetchOsrm(from, to, cache, state) {
  const key = `${from[0]},${from[1]};${to[0]},${to[1]}`
  if (cache[key]) return cache[key]

  const now = Date.now()
  const wait = state.lastFetchMs > 0 ? REQUEST_GAP_MS - (now - state.lastFetchMs) : 0
  if (wait > 0) await sleep(wait)

  const url = `${OSRM_BASE}/${from[0]},${from[1]};${to[0]},${to[1]}?overview=false`
  state.lastFetchMs = Date.now()
  const res = await fetch(url, {
    headers: { 'User-Agent': 'route-shade-map-build/1.0' },
  })
  if (!res.ok) {
    throw new Error(`OSRM HTTP ${res.status}`)
  }
  const data = await res.json()
  if (data.code !== 'Ok' || !data.routes?.length) {
    throw new Error(`OSRM ${data.code ?? 'error'}`)
  }
  const entry = {
    distanceM: data.routes[0].distance,
    durationS: data.routes[0].duration,
  }
  cache[key] = entry
  saveCache(cache)
  return entry
}

function fmtKm(m) {
  return `${(m / 1000).toFixed(1)} km`
}

function fmtMin(s) {
  return `${(s / 60).toFixed(1)} min`
}

function fmtPct(localVal, osrmVal) {
  if (!osrmVal) return 'n/a'
  const pct = ((localVal - osrmVal) / osrmVal) * 100
  const sign = pct >= 0 ? '+' : ''
  return `${sign}${pct.toFixed(1)}%`
}

async function main() {
  if (!fs.existsSync(ROADS_PATH)) {
    console.error(`Missing ${ROADS_PATH}. Build the road file first.`)
    process.exit(1)
  }

  const raw = fs.readFileSync(ROADS_PATH)
  const arrayBuffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
  const graph = parseRoads(arrayBuffer)
  const router = createRouter(graph)
  const cache = loadCache()
  const state = { lastFetchMs: 0 }

  const header = [
    'Trip'.padEnd(28),
    'Local km'.padStart(10),
    'OSRM km'.padStart(10),
    'Dist diff'.padStart(10),
    'Local min'.padStart(11),
    'OSRM min'.padStart(11),
    'Time diff'.padStart(10),
  ].join('  ')
  console.log(header)
  console.log('-'.repeat(header.length))

  const distDiffs = []
  const timeDiffs = []

  for (const [fromName, toName] of TRIPS) {
    const from = TOWNS[fromName]
    const to = TOWNS[toName]
    const label = `${fromName} - ${toName}`

    let local = null
    let localErr = null
    try {
      local = router.route(from, to)
    } catch (err) {
      localErr = err instanceof Error ? err.message : String(err)
    }

    let osrm = null
    let osrmErr = null
    try {
      osrm = await fetchOsrm(from, to, cache, state)
    } catch (err) {
      osrmErr = err instanceof Error ? err.message : String(err)
    }

    if (local && osrm) {
      const distPct = ((local.distanceM - osrm.distanceM) / osrm.distanceM) * 100
      const timePct = ((local.durationS - osrm.durationS) / osrm.durationS) * 100
      distDiffs.push(distPct)
      timeDiffs.push(timePct)
      console.log(
        [
          label.padEnd(28),
          fmtKm(local.distanceM).padStart(10),
          fmtKm(osrm.distanceM).padStart(10),
          fmtPct(local.distanceM, osrm.distanceM).padStart(10),
          fmtMin(local.durationS).padStart(11),
          fmtMin(osrm.durationS).padStart(11),
          fmtPct(local.durationS, osrm.durationS).padStart(10),
        ].join('  '),
      )
    } else {
      console.log(
        `${label.padEnd(28)}  local=${local ? `${fmtKm(local.distanceM)}/${fmtMin(local.durationS)}` : `ERR(${localErr})`}  osrm=${osrm ? `${fmtKm(osrm.distanceM)}/${fmtMin(osrm.durationS)}` : `ERR(${osrmErr})`}`,
      )
    }
  }

  console.log('-'.repeat(header.length))
  if (distDiffs.length > 0) {
    const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length
    const absAvg = (arr) => arr.reduce((a, b) => a + Math.abs(b), 0) / arr.length
    console.log(
      `Compared ${distDiffs.length}/${TRIPS.length} trips | mean dist diff: ${avg(distDiffs).toFixed(1)}% (abs ${absAvg(distDiffs).toFixed(1)}%) | mean time diff: ${avg(timeDiffs).toFixed(1)}% (abs ${absAvg(timeDiffs).toFixed(1)}%)`,
    )
  } else {
    console.log(`Compared 0/${TRIPS.length} trips.`)
  }
}

await main()
