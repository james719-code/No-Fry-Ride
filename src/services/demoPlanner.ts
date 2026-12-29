import {
  TripError,
  type Planner,
  type TripPlan,
  type TripRequest,
} from '@/core/api'
import { analyseTrip } from '@/core/exposure'
import { buildSamples } from '@/core/samples'
import type { LngLat, Route } from '@/core/types'
import { vehicleOf } from '@/core/vehicles'

const EARTH_RADIUS_M = 6_371_008.8
const DEMO_SPEED_MPS = (40 * 1000) / 3600 // 40 km/h
const SAME_PLACE_THRESHOLD_M = 20

const BICOL_BOUNDS = {
  minLng: 122.05,
  maxLng: 124.65,
  minLat: 11.55,
  maxLat: 14.65,
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180
}

function haversineMeters([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

function isInsideBicol([lng, lat]: LngLat): boolean {
  return (
    lng >= BICOL_BOUNDS.minLng &&
    lng <= BICOL_BOUNDS.maxLng &&
    lat >= BICOL_BOUNDS.minLat &&
    lat <= BICOL_BOUNDS.maxLat
  )
}

export function createDemoPlanner(): Planner {
  return {
    async planTrip(request: TripRequest): Promise<TripPlan> {
      if (!isInsideBicol(request.from) || !isInsideBicol(request.to)) {
        throw new TripError('outside-bicol')
      }

      const distanceM = haversineMeters(request.from, request.to)
      if (distanceM < SAME_PLACE_THRESHOLD_M) {
        throw new TripError('same-place')
      }

      const durationS = distanceM / DEMO_SPEED_MPS
      const route: Route = {
        coords: [request.from, request.to],
        durations: [durationS],
        ferry: [false],
        distanceM,
        durationS,
      }

      const samples = buildSamples(route, request.departMs, request.traffic)
      const vehicle = vehicleOf(request.vehicleId)
      const result = analyseTrip(vehicle, samples)

      return { route, samples, result }
    },
  }
}

export const demoPlanner: Planner = createDemoPlanner()
