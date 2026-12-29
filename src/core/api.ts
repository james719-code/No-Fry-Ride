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
  /** Only for trips on foot. */
  walk?: WalkInfo
}

export type WalkSide = 'left' | 'right' | 'either'

export interface WalkStep {
  /** Empty when the street has no name on the map. */
  street: string
  side: WalkSide
  metres: number
  sunMinutes: number
}

/** What the shade on a walk is based on. */
export interface WalkCoverage {
  town: string
  buildings: number
  /** Share of buildings whose height was measured; the rest count as one storey. */
  heights: number
  trees: boolean
}

export interface WalkInfo {
  /** Null when we have no shade data for the place, so only the way is known. */
  coverage: WalkCoverage | null
  /** The place may have shade data, but it could not be loaded. */
  shadeFailed?: boolean
  steps: WalkStep[]
  minutes: number
  sunMinutes: number
  /** The quickest way, when this plan is a shadier one. */
  fastest?: TripPlan
  /** A better hour for the same walk. */
  cooler?: { departMs: number; sunMinutes: number }
}

export type TripErrorCode = 'no-route' | 'outside-bicol' | 'same-place' | 'data-missing' | 'too-far-to-walk'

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
