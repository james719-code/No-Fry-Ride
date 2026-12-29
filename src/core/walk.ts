import type { WalkSide, WalkStep } from './api'
import { sunPosition } from './sun'
import type { LngLat, Route, Sample, SunPosition } from './types'

/** An easy pace in the heat, about 4.5 km/h. */
export const WALK_MPS = 1.25
export const WALKER_ID = 'walker'
/** Places further than this from any mapped street are not on the walking map. */
const SNAP_M = 300
const BINS = 24
const BIN_DEG = 360 / BINS
const BYTES_PER_SIDE = BINS / 2
/** Same steps as LEVELS in data/walk/build.py. */
const LEVELS = [0, 5, 10, 15, 20, 25, 30, 36, 42, 48, 55, 62, 70, 78, 85, 90]
/** Shade edges are soft because the skyline is only known to a few degrees. */
const SOFT_DEG = 6
/** Changing sides has to be worth crossing the street. */
const CROSS_FOR_M = 12
const METRES_PER_DEG = 111195
const RAD = Math.PI / 180

export interface WalkTown {
  nodeLng: Int32Array
  nodeLat: Int32Array
  from: Uint32Array
  to: Uint32Array
  firstPoint: Uint32Array
  firstSpot: Uint32Array
  name: Uint32Array
  pointLng: Int32Array
  pointLat: Int32Array
  metres: Float32Array
  /** 24 directions of 4 bits for the left and then the right side of every spot. */
  skyline: Uint8Array
  names: string[]
}

export function parseWalkTown(buffer: ArrayBuffer): WalkTown {
  const length = new DataView(buffer).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as {
    version: number; nodes: number; edges: number; points: number; spots: number; names: string[]
  }
  if (head.version !== 1) throw new Error('Unknown walking map version')
  let at = 4 + length
  const take = <T>(Type: new (b: ArrayBuffer, o: number, n: number) => T, n: number): T => {
    const part = new Type(buffer, at, n)
    at += n * 4
    return part
  }
  const { nodes, edges, points, spots } = head
  const town = {
    nodeLng: take(Int32Array, nodes),
    nodeLat: take(Int32Array, nodes),
    from: take(Uint32Array, edges),
    to: take(Uint32Array, edges),
    firstPoint: take(Uint32Array, edges + 1),
    firstSpot: take(Uint32Array, edges + 1),
    name: take(Uint32Array, edges),
    pointLng: take(Int32Array, points),
    pointLat: take(Int32Array, points),
    metres: take(Float32Array, edges),
    names: head.names,
  }
  const skyline = new Uint8Array(buffer, at)
  if (skyline.length !== spots * 2 * BYTES_PER_SIDE) throw new Error('The walking map is cut short')
  return { ...town, skyline }
}

function metresBetween(a: LngLat, b: LngLat): number {
  return Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD), b[1] - a[1]) * METRES_PER_DEG
}

function bearing(a: LngLat, b: LngLat): number {
  return (Math.atan2((b[0] - a[0]) * Math.cos(a[1] * RAD), b[1] - a[1]) / RAD + 360) % 360
}

interface Snap {
  edge: number
  /** Metres along the edge. */
  at: number
  distance: number
}

/** Part of a street walked in one direction, from one distance along it to another. */
interface Leg {
  edge: number
  start: number
  end: number
}

export interface Walk {
  route: Route
  samples: Sample[]
  /** Share of direct sun at each sample, before mountains. */
  exposure: number[]
  steps: WalkStep[]
  minutes: number
  sunMinutes: number
}

export interface WalkRouter {
  /** `avoidSun` is how many extra seconds a second in the sun counts for. Null when there is no way. */
  walk(from: LngLat, to: LngLat, departMs: number, avoidSun: number): Walk | null
}

export function createWalkRouter(town: WalkTown): WalkRouter {
  const { from, to, firstPoint, firstSpot, metres, skyline } = town
  const nodeCount = town.nodeLng.length
  const point = (i: number): LngLat => [town.pointLng[i] / 1e6, town.pointLat[i] / 1e6]

  const outStart = new Uint32Array(nodeCount + 1)
  for (let e = 0; e < from.length; e++) {
    outStart[from[e] + 1]++
    outStart[to[e] + 1]++
  }
  for (let n = 0; n < nodeCount; n++) outStart[n + 1] += outStart[n]
  const outEdge = new Uint32Array(from.length * 2)
  const fill = outStart.slice()
  for (let e = 0; e < from.length; e++) {
    outEdge[fill[from[e]]++] = e
    outEdge[fill[to[e]]++] = e
  }

  const level = (spot: number, side: number, bin: number): number => {
    const byte = skyline[(spot * 2 + side) * BYTES_PER_SIDE + (bin >> 1)]
    return LEVELS[bin & 1 ? byte >> 4 : byte & 15]
  }

  /** Share of direct sun at a spot. `side` is 0 for left and 1 for right, as the street is drawn. */
  const lit = (spot: number, side: number, sun: SunPosition): number => {
    if (sun.elevation <= 0) return 0
    const turn = sun.azimuth / BIN_DEG
    const bin = Math.floor(turn)
    const t = turn - bin
    const edgeOfSky = level(spot, side, bin % BINS) * (1 - t) + level(spot, side, (bin + 1) % BINS) * t
    return Math.max(0, Math.min(1, (sun.elevation - edgeOfSky) / SOFT_DEG + 0.5))
  }

  /** Metres in the sun on each side as drawn, over part of a street. */
  const sunMetres = (edge: number, start: number, end: number, sun: SunPosition): [number, number] => {
    const first = firstSpot[edge]
    const count = firstSpot[edge + 1] - first
    const size = metres[edge] / count
    const low = Math.min(start, end)
    const high = Math.max(start, end)
    const sums: [number, number] = [0, 0]
    if (sun.elevation <= 0 || size <= 0) return sums
    const last = Math.min(count - 1, Math.floor(high / size))
    for (let i = Math.min(count - 1, Math.floor(low / size)); i <= last; i++) {
      const covered = Math.min(high, (i + 1) * size) - Math.max(low, i * size)
      if (covered <= 0) continue
      sums[0] += covered * lit(first + i, 0, sun)
      sums[1] += covered * lit(first + i, 1, sun)
    }
    return sums
  }

  const snap = (place: LngLat): Snap | null => {
    const kx = Math.cos(place[1] * RAD) * METRES_PER_DEG
    let best: Snap | null = null
    for (let e = 0; e < from.length; e++) {
      let along = 0
      for (let i = firstPoint[e]; i < firstPoint[e + 1] - 1; i++) {
        const a = point(i)
        const b = point(i + 1)
        const ax = (a[0] - place[0]) * kx
        const ay = (a[1] - place[1]) * METRES_PER_DEG
        const dx = (b[0] - a[0]) * kx
        const dy = (b[1] - a[1]) * METRES_PER_DEG
        const length = Math.hypot(dx, dy)
        const t = length > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (length * length))) : 0
        const distance = Math.hypot(ax + dx * t, ay + dy * t)
        if (!best || distance < best.distance) best = { edge: e, at: along + t * length, distance }
        along += length
      }
    }
    if (!best || best.distance > SNAP_M) return null
    return { ...best, at: Math.min(best.at, metres[best.edge]) }
  }

  function search(a: Snap, b: Snap, departMs: number, avoidSun: number): Leg[] | null {
    const suns = new Map<number, SunPosition>()
    const place = point(firstPoint[a.edge])
    const sunAt = (seconds: number): SunPosition => {
      const minute = Math.floor(seconds / 60)
      let sun = suns.get(minute)
      if (!sun) suns.set(minute, (sun = sunPosition(departMs + minute * 60000, place[0], place[1])))
      return sun
    }
    const cost = new Float64Array(nodeCount).fill(Infinity)
    const seconds = new Float64Array(nodeCount)
    const cameBy = new Int32Array(nodeCount).fill(-1)
    const cameFrom = new Int32Array(nodeCount).fill(-1)
    const done = new Uint8Array(nodeCount)
    const price = (edge: number, start: number, end: number, at: number): number => {
      const time = Math.abs(end - start) / WALK_MPS
      if (avoidSun === 0) return time
      return time + (avoidSun * Math.min(...sunMetres(edge, start, end, sunAt(at)))) / WALK_MPS
    }

    // A small binary heap of [cost, node]
    const heap: [number, number][] = []
    const push = (item: [number, number]): void => {
      let i = heap.length
      heap.push(item)
      while (i > 0) {
        const up = (i - 1) >> 1
        if (heap[up][0] <= item[0]) break
        heap[i] = heap[up]
        i = up
      }
      heap[i] = item
    }
    const pop = (): [number, number] => {
      const top = heap[0]
      const item = heap.pop()!
      if (heap.length > 0) {
        let i = 0
        for (;;) {
          let next = i * 2 + 1
          if (next >= heap.length) break
          if (next + 1 < heap.length && heap[next + 1][0] < heap[next][0]) next++
          if (heap[next][0] >= item[0]) break
          heap[i] = heap[next]
          i = next
        }
        heap[i] = item
      }
      return top
    }
    const reach = (node: number, c: number, s: number, edge: number, previous: number): void => {
      if (c >= cost[node]) return
      cost[node] = c
      seconds[node] = s
      cameBy[node] = edge
      cameFrom[node] = previous
      push([c, node])
    }

    let bestCost = Infinity
    let bestEnd = -1
    let direct = false
    if (a.edge === b.edge) {
      bestCost = price(a.edge, a.at, b.at, 0)
      direct = true
    }
    reach(from[a.edge], price(a.edge, a.at, 0, 0), a.at / WALK_MPS, a.edge, -1)
    reach(to[a.edge], price(a.edge, a.at, metres[a.edge], 0), (metres[a.edge] - a.at) / WALK_MPS, a.edge, -1)

    while (heap.length > 0) {
      const [c, node] = pop()
      if (c >= bestCost) break
      if (done[node]) continue
      done[node] = 1
      const s = seconds[node]
      for (const [end, start] of [[from[b.edge], 0], [to[b.edge], metres[b.edge]]]) {
        if (end !== node) continue
        const total = c + price(b.edge, start, b.at, s)
        if (total < bestCost) {
          bestCost = total
          bestEnd = node
          direct = false
        }
      }
      for (let i = outStart[node]; i < outStart[node + 1]; i++) {
        const e = outEdge[i]
        const forward = from[e] === node
        const next = forward ? to[e] : from[e]
        if (done[next]) continue
        const m = metres[e]
        reach(next, c + (forward ? price(e, 0, m, s) : price(e, m, 0, s)), s + m / WALK_MPS, e, node)
      }
    }

    if (direct) return [{ edge: a.edge, start: a.at, end: b.at }]
    if (bestEnd < 0) return null
    const legs: Leg[] = [{ edge: b.edge, start: from[b.edge] === bestEnd ? 0 : metres[b.edge], end: b.at }]
    if (from[b.edge] === to[b.edge] && b.at > metres[b.edge] / 2) legs[0].start = metres[b.edge]
    for (let node = bestEnd; node >= 0; node = cameFrom[node]) {
      const e = cameBy[node]
      const previous = cameFrom[node]
      if (previous < 0) legs.push({ edge: e, start: a.at, end: from[e] === node && !(to[e] === node && a.at > metres[e] / 2) ? 0 : metres[e] })
      else legs.push(from[e] === previous ? { edge: e, start: 0, end: metres[e] } : { edge: e, start: metres[e], end: 0 })
    }
    return legs.reverse().filter((leg) => Math.abs(leg.end - leg.start) > 0.5)
  }

  /** The bends of a street between two distances along it, in walking order. */
  function shape({ edge, start, end }: Leg): LngLat[] {
    const line: LngLat[] = []
    for (let i = firstPoint[edge]; i < firstPoint[edge + 1]; i++) line.push(point(i))
    const low = Math.min(start, end)
    const high = Math.max(start, end)
    const cut: LngLat[] = []
    let along = 0
    for (let i = 0; i < line.length - 1; i++) {
      const length = metresBetween(line[i], line[i + 1])
      const at = (d: number): LngLat => {
        const t = length > 0 ? Math.max(0, Math.min(1, (d - along) / length)) : 0
        return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t]
      }
      if (cut.length === 0 && low <= along + length + 0.5) cut.push(at(low))
      if (cut.length > 0) {
        cut.push(at(high))
        if (high <= along + length) break
      }
      along += length
    }
    return start <= end ? cut : cut.reverse()
  }

  function describe(legs: Leg[], departMs: number): Walk {
    const coords: LngLat[] = []
    const durations: number[] = []
    const samples: Sample[] = []
    const exposure: number[] = []
    const steps: WalkStep[] = []
    let walked = 0
    let sunSeconds = 0
    let side: WalkSide = 'either'

    for (const leg of legs) {
      const { edge, start, end } = leg
      const length = Math.abs(end - start)
      const forward = end >= start
      const line = shape(leg)
      const sun = sunPosition(departMs + (walked / WALK_MPS) * 1000, line[0][0], line[0][1])
      const drawn = sunMetres(edge, start, end, sun)
      // Walking against the direction the street was drawn swaps left and right
      const [left, right] = forward ? drawn : [drawn[1], drawn[0]]
      const gain = Math.abs(left - right)
      const better: WalkSide = left < right ? 'left' : 'right'
      if (gain >= CROSS_FOR_M || (side === 'either' && gain >= 5)) side = better
      const kept = side === 'either' ? better : side
      const drawnSide = (kept === 'left') === forward ? 0 : 1

      const pieces = Math.max(1, Math.round(length / 10))
      const lineLengths = line.slice(1).map((p, i) => metresBetween(line[i], p))
      const lineTotal = lineLengths.reduce((a, b) => a + b, 0) || 1
      const spots = firstSpot[edge + 1] - firstSpot[edge]
      let legSun = 0
      let segment = 0
      let before = 0
      for (let i = 0; i < pieces; i++) {
        const t = (i + 0.5) / pieces
        while (segment < lineLengths.length - 1 && before + lineLengths[segment] < t * lineTotal) before += lineLengths[segment++]
        const k = lineLengths[segment] > 0 ? (t * lineTotal - before) / lineLengths[segment] : 0
        const a = line[segment]
        const b = line[segment + 1] ?? a
        const timeMs = departMs + ((walked + t * length) / WALK_MPS) * 1000
        const at = (start + (end - start) * t) / metres[edge]
        const spot = firstSpot[edge] + Math.max(0, Math.min(spots - 1, Math.floor(at * spots)))
        const lng = a[0] + (b[0] - a[0]) * k
        const lat = a[1] + (b[1] - a[1]) * k
        const share = lit(spot, drawnSide, sunPosition(timeMs, lng, lat))
        const durationS = length / pieces / WALK_MPS
        samples.push({ lng, lat, heading: bearing(a, b), timeMs, durationS, distanceM: walked + t * length, ferry: false })
        exposure.push(share)
        legSun += share * durationS
      }
      sunSeconds += legSun

      line.forEach((p, i) => {
        if (coords.length > 0 && i === 0) return
        if (coords.length > 0) durations.push(((lineLengths[i - 1] / lineTotal) * length) / WALK_MPS)
        coords.push(p)
      })

      const street = town.names[town.name[edge]]
      const last = steps[steps.length - 1]
      const says: WalkSide = side
      if (last && last.side === says && (last.street === street || length < 25)) {
        last.metres += length
        last.sunMinutes += legSun / 60
      } else {
        steps.push({ street, side: says, metres: length, sunMinutes: legSun / 60 })
      }
      walked += length
    }

    return {
      route: { coords, durations, ferry: durations.map(() => false), distanceM: walked, durationS: walked / WALK_MPS },
      samples,
      exposure,
      steps,
      minutes: walked / WALK_MPS / 60,
      sunMinutes: sunSeconds / 60,
    }
  }

  return {
    walk(start, goal, departMs, avoidSun) {
      const a = snap(start)
      const b = snap(goal)
      if (!a || !b) return null
      const legs = search(a, b, departMs, avoidSun)
      return legs && legs.length > 0 ? describe(legs, departMs) : null
    },
  }
}

/** A detour may add this much to the fastest walk. */
const MOST_EXTRA = 0.35
const EXTRA_MIN = 2
/** Less than this saved is not worth a different route. */
const WORTH_MIN = 1

/** The fastest walk, and a shadier one when it saves enough sun for a reasonable detour. */
export function shadyAndFast(
  router: WalkRouter,
  from: LngLat,
  to: LngLat,
  departMs: number,
): { fast: Walk; shady: Walk | null } | null {
  const fast = router.walk(from, to, departMs, 0)
  if (!fast) return null
  let shady: Walk | null = null
  for (const avoidSun of [0.5, 1, 2, 4]) {
    const other = router.walk(from, to, departMs, avoidSun)
    if (!other || other.minutes > fast.minutes * (1 + MOST_EXTRA) + EXTRA_MIN) continue
    if (fast.sunMinutes - other.sunMinutes < WORTH_MIN) continue
    if (!shady || other.sunMinutes < shady.sunMinutes - WORTH_MIN / 2) shady = other
  }
  return { fast, shady }
}

const HOUR = 3600_000

/** The closest hour within four that halves the time in the sun, or null when none helps much. */
export function cooler(router: WalkRouter, from: LngLat, to: LngLat, departMs: number, sunMinutes: number): { departMs: number; sunMinutes: number } | null {
  if (sunMinutes < 3) return null
  for (const hours of [1, -1, 2, -2, 3, -3, 4, -4]) {
    const at = departMs + hours * HOUR
    // Only while it is light: "walk at night" is not useful advice
    if (sunPosition(at, from[0], from[1]).elevation < 4) continue
    const other = router.walk(from, to, at, 1)
    if (other && other.sunMinutes <= sunMinutes / 2) return { departMs: at, sunMinutes: other.sunMinutes }
  }
  return null
}
