import { useCallback, useEffect, useRef, useState } from 'react'
import {
  TripError,
  type Place,
  type Planner,
  type TripErrorCode,
  type TripPlan,
} from '@/core/api'
import type { VehicleId } from '@/core/types'
import { defaultDepartureMs } from '@/hooks/phTime'

export const PLAN_DEBOUNCE_MS = 300
export const MIN_TRAFFIC = 1
export const MAX_TRAFFIC = 2.5

export const TRAFFIC_PRESETS = [
  { label: 'Light', value: 1 },
  { label: 'Moderate', value: 1.4 },
  { label: 'Heavy', value: 2 },
] as const

const VALID_ERROR_CODES = new Set<TripErrorCode>([
  'no-route',
  'outside-bicol',
  'same-place',
  'data-missing',
  'too-far-to-walk',
])

function extractErrorCode(err: unknown): TripErrorCode | null {
  if (err instanceof TripError) return err.code
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string' &&
    VALID_ERROR_CODES.has((err as { code: TripErrorCode }).code)
  ) {
    return (err as { code: TripErrorCode }).code
  }
  return null
}

function clampTraffic(value: number): number {
  if (!Number.isFinite(value)) return MIN_TRAFFIC
  const clamped = Math.min(MAX_TRAFFIC, Math.max(MIN_TRAFFIC, value))
  return Math.round(clamped * 100) / 100
}

export type WalkChoice = 'shade' | 'fast'

interface SettledPlan {
  key: string
  planner: Planner
  plan: TripPlan | null
  error: TripErrorCode | null
}

export interface InitialTripParams {
  from?: Place | null
  to?: Place | null
  vehicleId?: VehicleId | null
}

export interface UseTripOptions {
  debounceMs?: number
  initialVehicleId?: VehicleId
  initialTraffic?: number
  initialDepartMs?: number
}

export interface UseTripResult {
  from: Place | null
  to: Place | null
  departMs: number
  vehicleId: VehicleId
  traffic: number
  selectedSeatId: string | null
  plan: TripPlan | null
  /** On foot: the shadier plan while a faster one exists too. */
  shadiest: TripPlan | null
  walkChoice: WalkChoice
  setWalkChoice: (choice: WalkChoice) => void
  loading: boolean
  error: TripErrorCode | null
  setFrom: (place: Place | null) => void
  setTo: (place: Place | null) => void
  swapPlaces: () => void
  setDepartMs: (ms: number) => void
  setVehicleId: (id: VehicleId) => void
  setTraffic: (value: number) => void
  setSelectedSeatId: (seatId: string | null) => void
  applyInitialParams: (params: InitialTripParams) => void
}

export function useTrip(
  planner: Planner,
  options: UseTripOptions = {},
): UseTripResult {
  const {
    debounceMs = PLAN_DEBOUNCE_MS,
    initialVehicleId = 'bus',
    initialTraffic = 1,
    initialDepartMs,
  } = options

  const [endpoints, setEndpoints] = useState<{
    from: Place | null
    to: Place | null
  }>({ from: null, to: null })

  const [departMs, setDepartMs] = useState<number>(
    () => initialDepartMs ?? defaultDepartureMs(),
  )

  const [seating, setSeating] = useState<{
    vehicleId: VehicleId
    selectedSeatId: string | null
  }>({
    vehicleId: initialVehicleId,
    selectedSeatId: null,
  })

  const [traffic, setTrafficState] = useState<number>(() =>
    clampTraffic(initialTraffic),
  )

  const [walkChoice, setWalkChoice] = useState<WalkChoice>('shade')
  const [settled, setSettled] = useState<SettledPlan | null>(null)
  const requestSeqRef = useRef(0)
  const skipDebounceOnceRef = useRef(false)

  const setFrom = useCallback((place: Place | null) => {
    setEndpoints((prev) => ({ ...prev, from: place }))
    setSeating((prev) =>
      prev.selectedSeatId === null ? prev : { ...prev, selectedSeatId: null },
    )
  }, [])

  const setTo = useCallback((place: Place | null) => {
    setEndpoints((prev) => ({ ...prev, to: place }))
    setSeating((prev) =>
      prev.selectedSeatId === null ? prev : { ...prev, selectedSeatId: null },
    )
  }, [])

  const swapPlaces = useCallback(() => {
    setEndpoints((prev) => ({ from: prev.to, to: prev.from }))
    setSeating((prev) =>
      prev.selectedSeatId === null ? prev : { ...prev, selectedSeatId: null },
    )
  }, [])

  const setVehicleId = useCallback((nextId: VehicleId) => {
    setSeating((prev) =>
      prev.vehicleId === nextId
        ? prev
        : { vehicleId: nextId, selectedSeatId: null },
    )
  }, [])

  const setSelectedSeatId = useCallback((seatId: string | null) => {
    setSeating((prev) => ({ ...prev, selectedSeatId: seatId }))
  }, [])

  const setTraffic = useCallback((value: number) => {
    setTrafficState(clampTraffic(value))
  }, [])

  const applyInitialParams = useCallback((params: InitialTripParams) => {
    if (params.from && params.to) {
      skipDebounceOnceRef.current = true
    }
    if (params.from !== undefined || params.to !== undefined) {
      setEndpoints((prev) => ({
        from: params.from ?? prev.from,
        to: params.to ?? prev.to,
      }))
    }
    if (params.vehicleId) {
      setSeating({ vehicleId: params.vehicleId, selectedSeatId: null })
    }
  }, [])

  const { from, to } = endpoints
  const { vehicleId, selectedSeatId } = seating
  const fromLng = from?.coord[0]
  const fromLat = from?.coord[1]
  const toLng = to?.coord[0]
  const toLat = to?.coord[1]

  const hasEndpoints =
    fromLng !== undefined &&
    fromLat !== undefined &&
    toLng !== undefined &&
    toLat !== undefined

  const requestKey = hasEndpoints
    ? `${fromLng},${fromLat}|${toLng},${toLat}|${departMs}|${traffic}|${vehicleId}`
    : null

  useEffect(() => {
    requestSeqRef.current += 1

    if (!requestKey || !hasEndpoints) {
      skipDebounceOnceRef.current = false
      return
    }

    const delay = skipDebounceOnceRef.current ? 0 : debounceMs
    skipDebounceOnceRef.current = false

    const runPlan = () => {
      const activeSeq = ++requestSeqRef.current
      planner
        .planTrip({
          from: [fromLng, fromLat],
          to: [toLng, toLat],
          departMs,
          traffic,
          vehicleId,
        })
        .then((nextPlan) => {
          if (activeSeq !== requestSeqRef.current) return
          setSettled({
            key: requestKey,
            planner,
            plan: nextPlan,
            error: null,
          })
        })
        .catch((err: unknown) => {
          if (activeSeq !== requestSeqRef.current) return
          const code = extractErrorCode(err) ?? 'data-missing'
          setSettled({
            key: requestKey,
            planner,
            plan: null,
            error: code,
          })
        })
    }

    if (delay === 0) {
      runPlan()
      return () => {
        requestSeqRef.current += 1
      }
    }

    const timer = setTimeout(runPlan, delay)
    return () => {
      clearTimeout(timer)
      requestSeqRef.current += 1
    }
  }, [
    planner,
    requestKey,
    hasEndpoints,
    fromLng,
    fromLat,
    toLng,
    toLat,
    departMs,
    traffic,
    vehicleId,
    debounceMs,
  ])

  const isCurrent =
    requestKey !== null &&
    settled !== null &&
    settled.key === requestKey &&
    settled.planner === planner

  const planned = requestKey !== null && settled ? settled.plan : null
  const fastest = planned?.walk?.fastest
  const plan = fastest && walkChoice === 'fast' ? fastest : planned
  const error = isCurrent ? settled.error : null
  const loading = requestKey !== null && !isCurrent

  return {
    from,
    to,
    departMs,
    vehicleId,
    traffic,
    selectedSeatId,
    plan,
    shadiest: fastest ? planned : null,
    walkChoice,
    setWalkChoice,
    loading,
    error,
    setFrom,
    setTo,
    swapPlaces,
    setDepartMs,
    setVehicleId,
    setTraffic,
    setSelectedSeatId,
    applyInitialParams,
  }
}
