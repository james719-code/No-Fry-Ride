import { TripError, type Planner, type TripPlan, type TripRequest } from '../core/api.ts'
import type { WorkerPlanRequest, WorkerPlanResponse } from '../workers/trip.worker.ts'

interface PendingRequest {
  resolve: (plan: TripPlan) => void
  reject: (error: TripError) => void
}

export function createWorkerPlanner(): Planner {
  let worker: Worker | null = null
  let nextId = 1
  const pending = new Map<number, PendingRequest>()

  const failAll = (): void => {
    const entries = [...pending.values()]
    pending.clear()
    if (worker) {
      worker.terminate()
      worker = null
    }
    for (const entry of entries) {
      entry.reject(new TripError('data-missing'))
    }
  }

  const getWorker = (): Worker => {
    if (!worker) {
      worker = new Worker(new URL('../workers/trip.worker.ts', import.meta.url), {
        type: 'module',
      })
      worker.onmessage = (event: MessageEvent<WorkerPlanResponse>) => {
        const msg = event.data
        const entry = pending.get(msg.id)
        if (!entry) return
        pending.delete(msg.id)
        if (msg.ok) {
          entry.resolve(msg.plan)
        } else {
          entry.reject(new TripError(msg.code))
        }
      }
      worker.onerror = () => {
        failAll()
      }
      worker.onmessageerror = () => {
        failAll()
      }
    }
    return worker
  }

  return {
    planTrip(request: TripRequest): Promise<TripPlan> {
      const id = nextId++
      return new Promise<TripPlan>((resolve, reject) => {
        pending.set(id, { resolve, reject })
        const message: WorkerPlanRequest = { id, request }
        getWorker().postMessage(message)
      })
    },
  }
}
