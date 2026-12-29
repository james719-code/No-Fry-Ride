import { asset } from '../lib/asset'
import { gunzip } from '../lib/gunzip'
import { unpack } from '../core/pack'
import { TripError, type TripErrorCode, type TripPlan, type TripRequest } from '../core/api'
import { analyseTrip } from '../core/exposure'
import { createHeightReader, mountainTiles, openSkyAlong } from '../core/mountains'
import { parseRoadHeights, parseRoads } from '../core/roads'
import { createRouter, type Router } from '../core/routing'
import { buildSamples } from '../core/samples'
import { addSlopes } from '../core/slope'
import type { Sample } from '../core/types'
import { ROAD_TIME_FACTOR, VEHICLES } from '../core/vehicles'
import { planWalk } from './walkPlan'
import { loadTerrain } from './terrainTiles'

export interface WorkerPlanRequest {
  id: number
  request: TripRequest
}

export type WorkerPlanResponse =
  | { id: number; ok: true; plan: TripPlan }
  | { id: number; ok: false; code: TripErrorCode }

interface WorkerGlobal {
  onmessage: ((event: MessageEvent<WorkerPlanRequest>) => void) | null
  postMessage(message: WorkerPlanResponse): void
}

const workerSelf = globalThis as unknown as WorkerGlobal

let routerPromise: Promise<Router> | null = null

function looksLikeHtml(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 64))
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trimStart().toLowerCase()
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<!doctype')
}

/** The build swaps the two road files for packed copies about a third of the size (build/mapFiles.ts). */
const PACKED = import.meta.env.PROD
const roadFile = (name: 'roads' | 'road-heights'): string => asset(`/map/${name}${PACKED ? '.pack.gz' : '.bin'}`)

async function readRoadFile(response: Response): Promise<ArrayBuffer> {
  const bytes = await response.arrayBuffer()
  return PACKED ? unpack(new Uint8Array(await gunzip(bytes))) : bytes
}

/** Road heights are an extra: without them every road counts as level. */
async function loadRoadHeights(): Promise<ArrayBuffer | null> {
  try {
    const response = await fetch(roadFile('road-heights'))
    return response.ok ? await readRoadFile(response) : null
  } catch {
    return null
  }
}

async function loadRouter(): Promise<Router> {
  const heightsLoading = loadRoadHeights()
  const response = await fetch(roadFile('roads'))
  if (!response.ok) {
    throw new TripError('data-missing')
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.toLowerCase().includes('text/html')) {
    throw new TripError('data-missing')
  }

  const buffer = await readRoadFile(response).catch(() => {
    throw new TripError('data-missing')
  })
  if (looksLikeHtml(buffer)) {
    throw new TripError('data-missing')
  }

  try {
    const graph = parseRoads(buffer)
    const heights = await heightsLoading
    if (heights) graph.pointHeight = parseRoadHeights(heights, graph.pointLng.length)
    return createRouter(graph)
  } catch {
    throw new TripError('data-missing')
  }
}

function getRouter(): Promise<Router> {
  if (!routerPromise) {
    routerPromise = loadRouter().catch((err: unknown) => {
      routerPromise = null
      throw err instanceof TripError ? err : new TripError('data-missing')
    })
  }
  return routerPromise
}

/** Marks where mountains hide the sun. A trip is still worth showing without it, so failing is fine. */
async function addMountainShade(samples: Sample[]): Promise<boolean> {
  try {
    const heightAt = createHeightReader(await loadTerrain(mountainTiles(samples)))
    openSkyAlong(samples, heightAt).forEach((sky, i) => {
      if (sky < 1) samples[i].openSky = sky
    })
    return true
  } catch {
    return false
  }
}

async function handleRequest({ id, request }: WorkerPlanRequest): Promise<void> {
  try {
    if (request.vehicleId === 'walk') {
      const plan = await planWalk(request.from, request.to, request.departMs, getRouter, addMountainShade)
      workerSelf.postMessage({ id, ok: true, plan })
      return
    }
    const router = await getRouter()
    const route = router.route(request.from, request.to)
    const roadTimeFactor = request.traffic * ROAD_TIME_FACTOR[request.vehicleId]
    const samples = buildSamples(route, request.departMs, roadTimeFactor)
    addSlopes(samples, route)
    const vehicle = VEHICLES[request.vehicleId]
    const mountainsChecked = await addMountainShade(samples)
    const result = analyseTrip(vehicle, samples, samples.map((s) => s.openSky ?? 1))
    workerSelf.postMessage({ id, ok: true, plan: { route, samples, result, mountainsChecked } })
  } catch (err: unknown) {
    const code: TripErrorCode = err instanceof TripError ? err.code : 'data-missing'
    workerSelf.postMessage({ id, ok: false, code })
  }
}

workerSelf.onmessage = (event: MessageEvent<WorkerPlanRequest>) => {
  void handleRequest(event.data)
}
