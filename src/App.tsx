import { useEffect, useState } from 'react'
import { TripPanel } from '@/components/TripPanel'
import type { Place, Planner } from '@/core/api'
import { useTrip } from '@/hooks/useTrip'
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

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground md:flex-row">
      {/* Control panel: below map on mobile (<768px), 400px left column on desktop (>=768px) */}
      <aside
        aria-label="Trip planner controls"
        className="order-2 flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border bg-background md:order-1 md:h-full md:w-[400px] md:flex-none md:border-t-0 md:border-r"
      >
        <TripPanel
          trip={trip}
          places={places}
          placesLoading={placesLoading}
          placesError={placesError}
        />
      </aside>

      {/* Map area: top 38% on mobile (<768px), full-height right area on desktop (>=768px) */}
      <main
        aria-label="Route map"
        className="relative order-1 h-[38%] w-full shrink-0 bg-muted md:order-2 md:h-full md:flex-1"
      >
        <div className="absolute top-2.5 left-2.5 z-10 md:hidden">
          <a
            href="/"
            className="font-display inline-flex min-h-9 items-center rounded-md border border-border bg-background px-2.5 py-1 text-sm font-bold tracking-tight text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            No-Fry Ride
          </a>
        </div>
        <div data-slot="map" className="size-full" />
      </main>
    </div>
  )
}
