import type { LngLat, Route, Sample, TripResult, VehicleId } from './types'

export interface Place {
  name: string
  /** e.g. "Barangay, Naga City, Camarines Sur"; may be empty for a map click. */
  area: string
  kind: string
  coord: LngLat
}

export interface TripRequest {
  from: LngLat
  to: LngLat
  departMs: number
  /** 1 = free-flowing, up to 2.5 = heavy traffic. */
  traffic: number
  vehicleId: VehicleId
}

export interface TripPlan {
  route: Route
  samples: Sample[]
  result: TripResult
  /** False when the terrain could not be loaded, so mountain shade is not in the result. */
  mountainsChecked?: boolean
}

export type TripErrorCode = 'no-route' | 'outside-bicol' | 'same-place' | 'data-missing'

export class TripError extends Error {
  code: TripErrorCode
  constructor(code: TripErrorCode) {
    super(code)
    this.code = code
  }
}

export interface Planner {
  planTrip(request: TripRequest): Promise<TripPlan>
}
