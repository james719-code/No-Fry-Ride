import { useEffect, useMemo, useRef, useState } from 'react'
import { DeparturePicker } from '@/components/DeparturePicker'
import { PlaceSearch } from '@/components/PlaceSearch'
import { SeatMap } from '@/components/SeatMap'
import { VehicleTrafficControls } from '@/components/VehicleTrafficControls'
import { VerdictPanel } from '@/components/VerdictPanel'
import { formatTripSummaryMeta, parsePlanParams } from '@/components/planParams'
import { seatAdvice } from '@/components/verdict'
import { Button } from '@/components/ui/button'
import type { Place } from '@/core/api'
import type { Vehicle } from '@/core/types'
import { VEHICLES } from '@/core/vehicles'
import type { UseTripResult } from '@/hooks/useTrip'

export interface TripPanelProps {
  trip: UseTripResult
  places: Place[]
  placesLoading?: boolean
  placesError?: boolean
  initialSearch?: string
}

export function TripPanel({
  trip,
  places,
  placesLoading = false,
  placesError = false,
  initialSearch,
}: TripPanelProps) {
  const [isEditing, setIsEditing] = useState(false)
  const appliedParamsRef = useRef(false)
  const applyInitialParams = trip.applyInitialParams

  useEffect(() => {
    if (appliedParamsRef.current || places.length === 0) return
    appliedParamsRef.current = true
    const search =
      initialSearch ??
      (typeof window !== 'undefined' ? window.location.search : '')
    if (!search) return

    const parsed = parsePlanParams(search, places)
    if (parsed.from || parsed.to || parsed.vehicleId) {
      applyInitialParams({
        from: parsed.from,
        to: parsed.to,
        vehicleId: parsed.vehicleId,
      })
    }
  }, [places, initialSearch, applyInitialParams])

  const vehicle: Vehicle = VEHICLES[trip.vehicleId]

  const advice = useMemo(
    () =>
      trip.plan
        ? seatAdvice(trip.plan.result, vehicle, trip.selectedSeatId)
        : null,
    [trip.plan, vehicle, trip.selectedSeatId],
  )

  const hasPlan = Boolean(trip.plan)
  const showOpenForm = !hasPlan || isEditing

  const summaryMeta = formatTripSummaryMeta(
    trip.departMs,
    trip.vehicleId,
    trip.traffic,
  )

  return (
    <div className="flex flex-col gap-3.5 p-4">
      {/* Desktop app name header linking back to / (hidden on phones where it sits over the map) */}
      <header
        className={`hidden md:block ${hasPlan ? 'pb-0.5' : 'border-b border-border pb-3'}`}
      >
        <a
          href="/"
          className="font-display inline-block text-lg font-bold tracking-tight text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          No-Fry Ride
        </a>
        {!hasPlan && (
          <p className="mt-0.5 text-sm text-muted-foreground">
            Find the shady seat for your trip in Bicol.
          </p>
        )}
      </header>

      {/* 1. Verdict leads once planned (or error / loading) */}
      {(hasPlan || trip.error || trip.loading) && (
        <VerdictPanel
          plan={trip.plan}
          advice={advice}
          loading={trip.loading}
          error={trip.error}
        />
      )}

      {/* 2. Form: folded to a 2-line summary after planning, open before planning or when editing */}
      {showOpenForm ? (
        <div className="flex flex-col gap-2">
          {hasPlan && (
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Edit trip
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsEditing(false)}
                className="min-h-11 bg-card px-3 text-sm"
              >
                Done
              </Button>
            </div>
          )}

          <PlaceSearch
            places={places}
            placesLoading={placesLoading}
            placesError={placesError}
            from={trip.from}
            to={trip.to}
            onFromChange={trip.setFrom}
            onToChange={trip.setTo}
            onSwap={trip.swapPlaces}
          />

          <DeparturePicker
            departMs={trip.departMs}
            onChange={trip.setDepartMs}
          />

          <VehicleTrafficControls
            vehicleId={trip.vehicleId}
            onVehicleChange={trip.setVehicleId}
            traffic={trip.traffic}
            onTrafficChange={trip.setTraffic}
          />
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">
              {trip.from?.name} to {trip.to?.name}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {summaryMeta}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsEditing(true)}
            className="min-h-11 shrink-0 bg-background px-3 text-sm"
          >
            Edit
          </Button>
        </div>
      )}

      {/* 3. Seat map */}
      <SeatMap
        vehicleId={trip.vehicleId}
        result={trip.plan?.result ?? null}
        goodSeatIds={advice?.goodSeatIds ?? []}
        selectedSeatId={trip.selectedSeatId}
        onSelectSeat={trip.setSelectedSeatId}
      />
    </div>
  )
}
