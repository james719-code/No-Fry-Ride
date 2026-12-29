import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { computeRoadSpeedKmh } from '../lib/roads.mjs'
import { createStreetDensity } from '../lib/streets.mjs'

/**
 * Measures how fast vehicles really move on Bicol roads, by road type, in town and outside.
 * Reads the GPS tracks from pull-gps.mjs and the OpenStreetMap roads in data/raw/roads/.
 *   node data/speeds/measure.mjs
 */
const CELL = 0.002
const M_LAT = 111_195
const M_LNG = M_LAT * Math.cos((13.4 * Math.PI) / 180)
const NEAR_M = 22
const PIECE_S = 60 // measure over stretches of at least a minute, so slowing down counts
const BREAK_S = 180 // standing still longer than this is a stop-over, not driving
const read = (file) => JSON.parse(gunzipSync(fs.readFileSync(file)))

// Roads into a grid of straight pieces
const ways = new Map()
const nodes = new Map()
for (const file of fs.readdirSync('data/raw/roads').filter((f) => f.endsWith('.gz'))) {
  for (const e of read(`data/raw/roads/${file}`).elements) {
    if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat])
    else if (e.type === 'way' && e.tags?.highway && !ways.has(e.id)) ways.set(e.id, e)
  }
}
const grid = new Map()
for (const way of ways.values()) {
  for (let i = 1; i < way.nodes.length; i++) {
    const a = nodes.get(way.nodes[i - 1])
    const b = nodes.get(way.nodes[i])
    if (!a || !b) continue
    const piece = { way, a, b, angle: Math.atan2((b[1] - a[1]) * M_LAT, (b[0] - a[0]) * M_LNG) }
    const [x0, x1] = [a[0], b[0]].sort((p, q) => p - q).map((v, k) => Math.floor((v + (k ? 0.0003 : -0.0003)) / CELL))
    const [y0, y1] = [a[1], b[1]].sort((p, q) => p - q).map((v, k) => Math.floor((v + (k ? 0.0003 : -0.0003)) / CELL))
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const key = x * 100_000 + y
      if (!grid.has(key)) grid.set(key, [])
      grid.get(key).push(piece)
    }
  }
}

const density = createStreetDensity(ways.values(), nodes)

function roadAt(p, angle) {
  let best = null
  let bestM = NEAR_M
  for (const piece of grid.get(Math.floor(p[0] / CELL) * 100_000 + Math.floor(p[1] / CELL)) ?? []) {
    const dx = (piece.b[0] - piece.a[0]) * M_LNG, dy = (piece.b[1] - piece.a[1]) * M_LAT
    const px = (p[0] - piece.a[0]) * M_LNG, py = (p[1] - piece.a[1]) * M_LAT
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
    const away = Math.hypot(px - t * dx, py - t * dy)
    if (away < bestM && Math.abs(Math.sin(piece.angle - angle)) < 0.5) { best = piece.way; bestM = away }
  }
  return best
}

const rows = [] // { track, type, town, km, h, assumed, year, hour }
let runs = 0, slowRuns = 0, trackId = 0
for (const file of fs.readdirSync('data/raw/gps')) {
  for (const track of read(`data/raw/gps/${file}`)) {
    trackId++
    // Split where the recording jumps, pauses or goes back in time
    const parts = [[track[0]]]
    for (let i = 1; i < track.length; i++) {
      const [a, b] = [track[i - 1], track[i]]
      const s = b[2] - a[2]
      const m = Math.hypot((b[0] - a[0]) * M_LNG, (b[1] - a[1]) * M_LAT)
      if (s === 0) continue
      if (s < 0 || s > BREAK_S || m > 1500 || m / s > 38) parts.push([b])
      else parts.at(-1).push(b)
    }
    for (const part of parts) {
      if (part.length < 5) continue
      const pieces = []
      let from = 0, metres = 0
      for (let i = 1; i < part.length; i++) {
        metres += Math.hypot((part[i][0] - part[i - 1][0]) * M_LNG, (part[i][1] - part[i - 1][1]) * M_LAT)
        const s = part[i][2] - part[from][2]
        if (s >= PIECE_S) { pieces.push({ from, to: i, metres, s }); from = i; metres = 0 }
      }
      if (!pieces.length) continue
      // Leave out walking and cycling: a vehicle passes 35 km/h somewhere
      const speeds = pieces.map((p) => (p.metres / p.s) * 3.6).sort((a, b) => a - b)
      runs++
      if (speeds[Math.floor(speeds.length * 0.9)] < 35) { slowRuns++; continue }
      // Standing still for several minutes is a stop-over
      const still = pieces.map((p) => p.metres / p.s < 0.8)
      pieces.forEach((p, k) => {
        if (still[k] && (still[k - 1] || still[k + 1])) return
        const mid = part[Math.floor((p.from + p.to) / 2)]
        const votes = new Map()
        for (let i = p.from + 1; i <= p.to; i++) {
          const a = part[i - 1], b = part[i]
          const m = Math.hypot((b[0] - a[0]) * M_LNG, (b[1] - a[1]) * M_LAT)
          if (m < 3) continue
          const way = roadAt(b, Math.atan2((b[1] - a[1]) * M_LAT, (b[0] - a[0]) * M_LNG))
          if (way) votes.set(way, (votes.get(way) ?? 0) + m)
        }
        const types = new Map()
        for (const [way, m] of votes) types.set(way.tags.highway, (types.get(way.tags.highway) ?? 0) + m)
        const [type, m] = [...types].sort((a, b) => b[1] - a[1])[0] ?? []
        if (!type || m < p.metres * 0.6) return
        const way = [...votes].filter(([w]) => w.tags.highway === type).sort((a, b) => b[1] - a[1])[0][0]
        const when = new Date((mid[2] + 8 * 3600) * 1000)
        rows.push({ track: trackId, type, density: density(mid[0], mid[1]), km: p.metres / 1000, h: p.s / 3600, assumed: computeRoadSpeedKmh(way.tags, density(mid[0], mid[1])), unpaved: computeRoadSpeedKmh(way.tags) < computeRoadSpeedKmh({ ...way.tags, surface: 'asphalt' }), maxspeed: way.tags.maxspeed, year: when.getUTCFullYear(), hour: when.getUTCHours(), at: mid })
      })
    }
  }
}
fs.writeFileSync('data/raw/gps-speeds.json', JSON.stringify(rows))
console.log(`${trackId} recordings, ${runs} runs, ${slowRuns} left out as too slow for a vehicle, ${rows.length} minutes measured, ${Math.round(rows.reduce((s, r) => s + r.km, 0))} km`)

/** Each recording counts once, up to 20 km, so one long trip cannot decide the result. */
function summary(list) {
  const by = new Map()
  for (const r of list) { const t = by.get(r.track) ?? { km: 0, h: 0 }; t.km += r.km; t.h += r.h; by.set(r.track, t) }
  const trips = [...by.values()].filter((t) => t.km > 0.5).map((t) => ({ v: t.km / t.h, w: Math.min(20, t.km) })).sort((a, b) => a.v - b.v)
  const all = trips.reduce((s, t) => s + t.w, 0)
  const at = (share) => { let sum = 0; for (const t of trips) if ((sum += t.w) >= all * share) return Math.round(t.v); return NaN }
  const km = list.reduce((s, r) => s + r.km, 0), h = list.reduce((s, r) => s + r.h, 0)
  return `${String(Math.round(km)).padStart(5)} km ${String(trips.length).padStart(4)} trips  mean ${(km / h).toFixed(0)}  slower quarter ${at(0.25)}  middle ${at(0.5)}  faster quarter ${at(0.75)}`
}
for (const type of ['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential']) {
  const mine = rows.filter((r) => r.type === type)
  if (!mine.length) continue
  console.log(`\n${type}: the app uses ${(mine.reduce((s, r) => s + r.km, 0) / mine.reduce((s, r) => s + r.km / r.assumed, 0)).toFixed(0)} on average`)
  console.log('  all       ', summary(mine))
  for (const [name, lo, hi] of [['open <2', 0, 2], ['2-4', 2, 4], ['4-7', 4, 7], ['7-11', 7, 11], ['town >11', 11, 99]]) {
    const some = mine.filter((r) => r.density >= lo && r.density < hi)
    if (some.length > 5) console.log(`  ${name.padEnd(10)}`, summary(some))
  }
}
console.log('\nsince 2016', summary(rows.filter((r) => r.year >= 2016)), '\nbefore    ', summary(rows.filter((r) => r.year < 2016)))
