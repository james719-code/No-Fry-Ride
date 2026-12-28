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

const VALID_ERROR_CODES = new Set<TripErrorCode>([
  'no-route',
  'outside-bicol',
  'same-place',
  'data-missing',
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

interface SettledPlan {
  key: string
  vehicleId: VehicleId
  planner: Planner
  plan: TripPlan | null
  error: TripErrorCode | null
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
  loading: boolean
  error: TripErrorCode | null
  setFrom: (place: Place | null) => void
  setTo: (place: Place | null) => void
  swapPlaces: () => void
  setDepartMs: (ms: number) => void
  setVehicleId: (id: VehicleId) => void
  setTraffic: (value: number) => void
  setSelectedSeatId: (seatId: string | null) => void
}

export function useTrip(
  planner: Planner,
  options: UseTripOptions = {},
): UseTripResult {
  const {
    debounceMs = PLAN_DEBOUNCE_MS,
    initialVehicleId = 'car',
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

  const [settled, setSettled] = useState<SettledPlan | null>(null)
  const requestSeqRef = useRef(0)

  const setFrom = useCallback((place: Place | null) => {
    setEndpoints((prev) => ({ ...prev, from: place }))
  }, [])

  const setTo = useCallback((place: Place | null) => {
    setEndpoints((prev) => ({ ...prev, to: place }))
  }, [])

  const swapPlaces = useCallback(() => {
    setEndpoints((prev) => ({ from: prev.to, to: prev.from }))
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
      return
    }

    const timer = setTimeout(() => {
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
            vehicleId,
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
            vehicleId,
            planner,
            plan: null,
            error: code,
          })
        })
    }, debounceMs)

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

  // Keep the last plan on screen while updating, but never against another vehicle's seats.
  const plan =
    requestKey !== null && settled?.vehicleId === vehicleId ? settled.plan : null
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
    loading,
    error,
    setFrom,
    setTo,
    swapPlaces,
    setDepartMs,
    setVehicleId,
    setTraffic,
    setSelectedSeatId,
  }
}
