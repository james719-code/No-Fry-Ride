import { useEffect, useMemo, useRef } from 'react'
import { CabinView } from '@/cabin/CabinView'
import { FerryNote } from '@/cabin/FerryNote'
import { DeparturePicker } from '@/components/DeparturePicker'
import { JourneyCard } from '@/components/JourneyCard'
import { PlaceSearch } from '@/components/PlaceSearch'
import { SeatMap } from '@/components/SeatMap'
import { SiteNav } from '@/components/SiteNav'
import { VehicleTrafficControls } from '@/components/VehicleTrafficControls'
import { busLinesNote, formatTripDuration, mountainNote, sunTimesNote } from '@/components/tripFacts'
import { WalkDetails, WalkVerdict } from '@/components/WalkPanel'
import { VerdictPanel } from '@/components/VerdictPanel'
import { formatTripSummaryMeta, parsePlanParams } from '@/components/planParams'
import { seatAdvice } from '@/components/verdict'
import { Button } from '@/components/ui/button'
import type { Place } from '@/core/api'
import type { Vehicle } from '@/core/types'
import { vehicleOf } from '@/core/vehicles'
import type { PlaybackFrameListener } from '@/hooks/usePlayback'
import type { UseTripResult } from '@/hooks/useTrip'

export interface TripPanelProps {
  trip: UseTripResult
  places: Place[]
  placesLoading?: boolean
  placesError?: boolean
  isEditing?: boolean
  onEditingChange?: (editing: boolean) => void
  initialSearch?: string
  subscribePlayback?: (listener: PlaybackFrameListener) => () => void
  getExactIndex?: () => number
}

export function TripPanel({
  trip,
  places,
  placesLoading = false,
  placesError = false,
  isEditing = false,
  onEditingChange,
  initialSearch,
  subscribePlayback,
  getExactIndex,
}: TripPanelProps) {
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

  const vehicle: Vehicle = vehicleOf(trip.vehicleId)

  const advice = useMemo(
    () =>
      trip.plan && !trip.plan.walk && trip.vehicleId !== 'walk'
        ? seatAdvice(trip.plan.result, vehicle, trip.selectedSeatId)
        : null,
    [trip.plan, trip.vehicleId, vehicle, trip.selectedSeatId],
  )

  const hasPlan = Boolean(trip.plan)
  const onFoot = trip.vehicleId === 'walk'
  // Until the new plan arrives, the old one may still be for the other way of travelling
  const walkPlan = onFoot && trip.plan?.walk ? trip.plan : null
  const ridePlan = !onFoot && !trip.plan?.walk ? trip.plan : null
  const activeSeatId = trip.selectedSeatId ?? trip.plan?.result.bestSeatId ?? null
  const showOpenForm = !hasPlan || isEditing
  const busLines = busLinesNote(trip.vehicleId, trip.from?.name, trip.to?.name)

  const sunTimes = trip.plan && sunTimesNote(trip.plan.samples)
  const mountains = trip.plan && mountainNote(trip.plan)

  const tripFacts = trip.plan && (
    <div className="flex flex-col gap-1">
      <p className="text-[15px] font-semibold text-foreground">
        {formatTripDuration(trip.plan.samples)}
      </p>
      {sunTimes && <p className="text-sm text-muted-foreground">{sunTimes}</p>}
      {mountains && <p className="text-sm text-muted-foreground">{mountains}</p>}
      {busLines && <p className="text-sm text-muted-foreground">{busLines}</p>}
      <FerryNote samples={trip.plan.samples} />
    </div>
  )

  const summaryMeta = formatTripSummaryMeta(
    trip.departMs,
    trip.vehicleId,
    trip.traffic,
  )

  return (
    <div className="rise-in flex flex-col gap-3.5 p-4 pt-1 md:pt-4">
      {/* On phones the way home sits over the map instead */}
      <header className={hasPlan ? 'hidden pb-0.5 md:block' : 'pb-1'}>
        <div className="hidden md:block">
          <SiteNav />
        </div>
        {!hasPlan && (
          <>
            <h1 className="font-display text-[26px] md:mt-4 md:text-[30px] leading-[1.05] font-extrabold tracking-tight">
              Where are you headed?
            </h1>
            <p className="mt-1.5 text-[15px] text-muted-foreground">
              {onFoot ? 'Find the shadier way to walk in your Bicol town.' : 'Find the shady seat for your trip in Bicol.'}
            </p>
          </>
        )}
      </header>

      {/* 1. Verdict leads once planned (or error / loading) */}
      {walkPlan && !trip.error && <WalkVerdict plan={walkPlan} loading={trip.loading} />}
      {(!walkPlan || trip.error) && (hasPlan || trip.error || trip.loading) && (
        <VerdictPanel
          plan={ridePlan}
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
                onClick={() => onEditingChange?.(false)}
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
        <JourneyCard from={trip.from?.name} to={trip.to?.name} meta={summaryMeta} facts={tripFacts}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onEditingChange?.(true)}
            className="min-h-11 shrink-0 bg-background px-3.5 text-sm"
          >
            Edit
          </Button>
        </JourneyCard>
      )}

      {trip.plan && showOpenForm && tripFacts}

      {/* 3. 3D view of the seats, high up so it is seen without scrolling */}
      {walkPlan && (
        <WalkDetails
          plan={walkPlan}
          shadiest={trip.shadiest}
          choice={trip.walkChoice}
          onChoose={trip.setWalkChoice}
        />
      )}

      {ridePlan &&
        ridePlan.samples.length > 0 &&
        subscribePlayback &&
        getExactIndex && (
          <CabinView
            vehicleId={trip.vehicleId}
            samples={ridePlan.samples}
            activeSeatId={activeSeatId}
            activeSeatLabel={trip.selectedSeatId ? 'You' : 'Best'}
            subscribePlayback={subscribePlayback}
            getExactIndex={getExactIndex}
            onSelectSeat={trip.setSelectedSeatId}
          />
        )}

      {/* 4. Seat map */}
      {!onFoot && <SeatMap
        vehicleId={trip.vehicleId}
        result={ridePlan?.result ?? null}
        goodSeatIds={advice?.goodSeatIds ?? []}
        selectedSeatId={trip.selectedSeatId}
        onSelectSeat={trip.setSelectedSeatId}
      />}
    </div>
  )
}
