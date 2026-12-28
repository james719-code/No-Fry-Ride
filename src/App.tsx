import { useEffect, useState } from 'react'
import { DeparturePicker } from '@/components/DeparturePicker'
import { PlaceSearch } from '@/components/PlaceSearch'
import { SeatMap } from '@/components/SeatMap'
import { VehicleTrafficControls } from '@/components/VehicleTrafficControls'
import { VerdictPanel } from '@/components/VerdictPanel'
import type { Place, Planner } from '@/core/api'
import type { Vehicle } from '@/core/types'
import { VEHICLES } from '@/core/vehicles'
import { useTrip } from '@/hooks/useTrip'
import { demoPlanner } from '@/services/demoPlanner'
import { loadPlaces } from '@/services/places'

export interface AppProps {
  planner?: Planner
  initialPlaces?: Place[]
}

interface PlacesLoadState {
  status: 'loading' | 'ready' | 'error'
  items: Place[]
}

export default function App({
  planner = demoPlanner,
  initialPlaces,
}: AppProps) {
  const [loadedPlaces, setLoadedPlaces] = useState<PlacesLoadState>(() => ({
    status: initialPlaces ? 'ready' : 'loading',
    items: initialPlaces ?? [],
  }))

  useEffect(() => {
    if (initialPlaces) return
    let cancelled = false
    loadPlaces()
      .then((items) => {
        if (cancelled) return
        setLoadedPlaces({ status: 'ready', items })
      })
      .catch(() => {
        if (cancelled) return
        setLoadedPlaces({ status: 'error', items: [] })
      })
    return () => {
      cancelled = true
    }
  }, [initialPlaces])

  const places = initialPlaces ?? loadedPlaces.items
  const placesLoading = !initialPlaces && loadedPlaces.status === 'loading'
  const placesError = !initialPlaces && loadedPlaces.status === 'error'

  const trip = useTrip(planner)
  const vehicle: Vehicle = VEHICLES[trip.vehicleId]

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground md:flex-row">
      {/* Control panel: below map on mobile (<768px), 400px left column on desktop (>=768px) */}
      <aside
        aria-label="Trip planner controls"
        className="order-2 flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border bg-background md:order-1 md:h-full md:w-[400px] md:flex-none md:border-t-0 md:border-r"
      >
        <div className="flex flex-col gap-5 p-5">
          {/* 1. Header */}
          <header className="border-b border-border pb-4">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              No-Fry Ride
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Find the shady seat for your trip in Bicol.
            </p>
          </header>

          {/* 2. From and To */}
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

          {/* 3. Departure */}
          <DeparturePicker
            departMs={trip.departMs}
            onChange={trip.setDepartMs}
          />

          {/* 4. Vehicle and Traffic */}
          <VehicleTrafficControls
            vehicleId={trip.vehicleId}
            onVehicleChange={trip.setVehicleId}
            traffic={trip.traffic}
            onTrafficChange={trip.setTraffic}
          />

          {/* 5. Verdict */}
          <VerdictPanel
            plan={trip.plan}
            vehicle={vehicle}
            selectedSeatId={trip.selectedSeatId}
            loading={trip.loading}
            error={trip.error}
          />

          {/* 6. Seat map */}
          <SeatMap
            vehicleId={trip.vehicleId}
            result={trip.plan?.result ?? null}
            selectedSeatId={trip.selectedSeatId}
            onSelectSeat={trip.setSelectedSeatId}
          />
        </div>
      </aside>

      {/* Map area: top 45% on mobile (<768px), full-height right area on desktop (>=768px) */}
      <main
        aria-label="Route map"
        className="order-1 h-[45%] w-full shrink-0 bg-muted md:order-2 md:h-full md:flex-1"
      >
        <div data-slot="map" className="size-full" />
      </main>
    </div>
  )
}
