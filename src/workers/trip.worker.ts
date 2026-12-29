import { TripError, type TripErrorCode, type TripPlan, type TripRequest } from '../core/api'
import { analyseTrip } from '../core/exposure'
import { parseRoads } from '../core/roads'
import { createRouter, type Router } from '../core/routing'
import { buildSamples } from '../core/samples'
import { ROAD_TIME_FACTOR, VEHICLES } from '../core/vehicles'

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

async function loadRouter(): Promise<Router> {
  const response = await fetch('/map/roads.bin')
  if (!response.ok) {
    throw new TripError('data-missing')
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.toLowerCase().includes('text/html')) {
    throw new TripError('data-missing')
  }

  const buffer = await response.arrayBuffer()
  if (looksLikeHtml(buffer)) {
    throw new TripError('data-missing')
  }

  try {
    const graph = parseRoads(buffer)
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

async function handleRequest({ id, request }: WorkerPlanRequest): Promise<void> {
  try {
    const router = await getRouter()
    const route = router.route(request.from, request.to)
    const roadTimeFactor = request.traffic * ROAD_TIME_FACTOR[request.vehicleId]
    const samples = buildSamples(route, request.departMs, roadTimeFactor)
    const vehicle = VEHICLES[request.vehicleId]
    const result = analyseTrip(vehicle, samples)
    workerSelf.postMessage({ id, ok: true, plan: { route, samples, result } })
  } catch (err: unknown) {
    const code: TripErrorCode = err instanceof TripError ? err.code : 'data-missing'
    workerSelf.postMessage({ id, ok: false, code })
  }
}

workerSelf.onmessage = (event: MessageEvent<WorkerPlanRequest>) => {
  void handleRequest(event.data)
}
