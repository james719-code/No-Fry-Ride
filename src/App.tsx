import { ArrowLeft } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Timeline } from '@/components/Timeline'
import { TripPanel } from '@/components/TripPanel'
import type { Place, Planner } from '@/core/api'
import type { LngLat } from '@/core/types'
import { usePlayback } from '@/hooks/usePlayback'
import { useTrip } from '@/hooks/useTrip'
import { MapView } from '@/map/MapView'
import { loadPlaces } from '@/services/places'
import { createWorkerPlanner } from '@/services/planner'

const workerPlanner = createWorkerPlanner()

export interface AppProps {
  planner?: Planner
  initialPlaces?: Place[]
}

interface PlacesLoadState {
  status: 'loading' | 'ready' | 'error'
  items: Place[]
}

export default function App({
  planner = workerPlanner,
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
  const { from, to, setFrom, setTo } = trip
  const activeSeatId = trip.selectedSeatId ?? trip.plan?.result.bestSeatId ?? null
  const playback = usePlayback(trip.plan?.samples.length ?? 0, trip.plan)

  // A map click only fills an empty place, so a stray click never changes a planned trip.
  const handleMapPick = useCallback(
    (coord: LngLat) => {
      const picked: Place = {
        name: `${coord[1].toFixed(4)}, ${coord[0].toFixed(4)}`,
        area: 'Map pin',
        kind: 'pin',
        coord,
      }
      if (!from) setFrom(picked)
      else if (!to) setTo(picked)
    },
    [from, to, setFrom, setTo],
  )

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground md:flex-row">
      {/* Control panel: below map on mobile (<768px), 400px left column on desktop (>=768px) */}
      <aside
        aria-label="Trip planner controls"
        className="relative order-2 flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border bg-background md:order-1 md:h-full md:w-[400px] md:flex-none md:border-t-0 md:border-r"
      >
        <TripPanel
          trip={trip}
          places={places}
          placesLoading={placesLoading}
          placesError={placesError}
          subscribePlayback={playback.subscribe}
          getExactIndex={playback.getExactIndex}
        />
      </aside>

      {/* Map area: on mobile (<768px) a strip on top, smaller until there is a trip to show; full-height right area on desktop (>=768px) */}
      <main
        aria-label="Route map"
        className={`relative order-1 w-full shrink-0 bg-muted md:order-2 md:h-full md:flex-1 ${trip.plan ? 'h-[40%]' : 'h-[28%]'}`}
      >
        <div className="absolute top-2.5 left-2.5 z-10 md:hidden">
          <a
            href="/"
            aria-label="Back to the No-Fry Ride home page"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Home
          </a>
        </div>
        <MapView
          plan={trip.plan}
          seatId={activeSeatId}
          vehicleId={trip.vehicleId}
          index={playback.index}
          onPick={handleMapPick}
          start={from}
          end={to}
          subscribePlayback={playback.subscribe}
          getExactIndex={playback.getExactIndex}
        />
        {trip.plan && trip.plan.samples.length > 0 && (
          <div className="pointer-events-none absolute right-12 bottom-2 left-2 z-20 flex justify-center md:inset-x-3 md:bottom-8">
            <Timeline plan={trip.plan} seatId={activeSeatId} playback={playback} />
          </div>
        )}
      </main>
    </div>
  )
}
