import { TripError, type TripPlan, type WalkCoverage, type WalkInfo } from '../core/api'
import type { Router } from '../core/routing'
import { buildSamples } from '../core/samples'
import { sunPosition } from '../core/sun'
import type { LngLat, Route, Sample } from '../core/types'
import { cooler, createWalkRouter, parseWalkTown, shadyAndFast, WALK_MPS, WALKER_ID, type Walk, type WalkRouter } from '../core/walk'

/** One line of `public/map/walk/index.json`, written by data/walk/build.py. */
export interface WalkTownEntry {
  id: string
  name: string
  /** west, south, east, north */
  bounds: [number, number, number, number]
  buildings: number
  heights: number
  trees: boolean
}

const FURTHEST_WALK_M = 10_000
/** With fewer buildings than this the map is too empty to say anything about shade. */
export const FEWEST_BUILDINGS = 150

const inside = ([w, s, e, n]: WalkTownEntry['bounds'], [lng, lat]: LngLat): boolean =>
  lng >= w && lng <= e && lat >= s && lat <= n

/** The mapped town that holds both ends of the walk; the one centred nearest when towns overlap. */
export function townFor(towns: readonly WalkTownEntry[], from: LngLat, to: LngLat): WalkTownEntry | null {
  const middle: LngLat = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
  const away = ({ bounds: [w, s, e, n] }: WalkTownEntry) => Math.hypot((w + e) / 2 - middle[0], (s + n) / 2 - middle[1])
  return towns
    .filter((t) => t.buildings >= FEWEST_BUILDINGS && inside(t.bounds, from) && inside(t.bounds, to))
    .reduce<WalkTownEntry | null>((best, t) => (!best || away(t) < away(best) ? t : best), null)
}

let townsLoading: Promise<WalkTownEntry[]> | null = null
const routers = new Map<string, Promise<WalkRouter>>()

function loadTowns(): Promise<WalkTownEntry[]> {
  townsLoading ??= fetch('/map/walk/index.json')
    .then((r) => {
      if (!r.ok) throw new Error('No walking map')
      return r.json() as Promise<WalkTownEntry[]>
    })
    .catch((err: unknown) => {
      townsLoading = null
      throw err
    })
  return townsLoading
}

async function loadRouter(id: string): Promise<WalkRouter> {
  const response = await fetch(`/map/walk/${id}.bin.gz`)
  if (!response.ok) throw new Error('No walking map')
  let bytes = await response.arrayBuffer()
  // Some servers unpack .gz files themselves
  if (new DataView(bytes).getUint16(0) === 0x1f8b) {
    bytes = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  }
  return createWalkRouter(parseWalkTown(bytes))
}

function routerFor(id: string): Promise<WalkRouter> {
  let router = routers.get(id)
  if (!router) {
    router = loadRouter(id).catch((err: unknown) => {
      routers.delete(id)
      throw err
    })
    routers.set(id, router)
  }
  return router
}

function planOf(route: Route, samples: Sample[], exposure: number[], walk: WalkInfo, mountainsChecked: boolean): TripPlan {
  const lit = exposure.map((share, i) => share * (samples[i].openSky ?? 1))
  lit.forEach((share, i) => {
    samples[i].lit = share
  })
  const sunMinutes = lit.reduce((sum, share, i) => sum + (share * samples[i].durationS) / 60, 0)
  return {
    route,
    samples,
    mountainsChecked,
    walk: { ...walk, sunMinutes },
    result: {
      seats: [{ seatId: WALKER_ID, sunMinutes, weightedMinutes: sunMinutes, exposure: lit }],
      roadMinutes: samples.reduce((sum, s) => sum + s.durationS / 60, 0),
      bestSeatId: WALKER_ID,
      seatMatters: false,
    },
  }
}

export async function planWalk(
  from: LngLat,
  to: LngLat,
  departMs: number,
  roads: () => Promise<Router>,
  addMountainShade: (samples: Sample[]) => Promise<boolean>,
): Promise<TripPlan> {
  const straight = Math.hypot((to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180), to[1] - from[1]) * 111195
  if (straight > FURTHEST_WALK_M) throw new TripError('too-far-to-walk')
  if (straight < 20) throw new TripError('same-place')

  let shadeFailed = false as boolean
  const failed = () => {
    shadeFailed = true
    return null
  }
  const town = await loadTowns().then((towns) => townFor(towns, from, to)).catch(failed)
  if (town) {
    const router = await routerFor(town.id).catch(failed)
    const found = router && shadyAndFast(router, from, to, departMs)
    if (router && found) {
      const coverage: WalkCoverage = { town: town.name, buildings: town.buildings, heights: town.heights, trees: town.trees }
      const finish = async (w: Walk): Promise<TripPlan> => {
        const checked = await addMountainShade(w.samples)
        return planOf(w.route, w.samples, w.exposure, { coverage, steps: w.steps, minutes: w.minutes, sunMinutes: w.sunMinutes }, checked)
      }
      const fast = await finish(found.fast)
      const plan = found.shady ? await finish(found.shady) : fast
      const better = cooler(router, from, to, departMs, plan.walk!.sunMinutes)
      return { ...plan, walk: { ...plan.walk!, ...(found.shady && { fastest: fast }), ...(better && { cooler: better }) } }
    }
  }

  // No shade data here: still show the way along the roads, with every daylight minute counted as sun
  const road = (await roads()).route(from, to)
  if (road.ferry.some(Boolean)) throw new TripError('no-route')
  if (road.distanceM > FURTHEST_WALK_M * 1.3) throw new TripError('too-far-to-walk')
  const pace = road.distanceM / WALK_MPS / Math.max(1e-6, road.durationS)
  const route: Route = { ...road, durations: road.durations.map((s) => s * pace), durationS: road.distanceM / WALK_MPS }
  const samples = buildSamples(route, departMs, 1)
  const checked = await addMountainShade(samples)
  const exposure = samples.map((s) => (sunPosition(s.timeMs, s.lng, s.lat).elevation > 0 ? 1 : 0))
  return planOf(route, samples, exposure, { coverage: null, shadeFailed, steps: [], minutes: route.durationS / 60, sunMinutes: 0 }, checked)
}
