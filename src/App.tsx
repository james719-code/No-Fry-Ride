import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Timeline } from '@/components/Timeline'
import { TripPanel } from '@/components/TripPanel'
import type { Place, Planner } from '@/core/api'
import type { LngLat } from '@/core/types'
import { useBottomSheet } from '@/hooks/useBottomSheet'
import { useIsDesktop } from '@/hooks/useIsDesktop'
import { usePlayback } from '@/hooks/usePlayback'
import { useTrip } from '@/hooks/useTrip'
import { MapView } from '@/map/MapView'
import { SunAngle } from '@/map/SunAngle'
import { ViewSwitch } from '@/map/ViewSwitch'
import { isChase, playbackRate, type MapInsets, type MapViewMode } from '@/map/views'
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

  const { plan } = trip
  const isDesktop = useIsDesktop()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const sheet = useBottomSheet(rootRef, plan ? 0.46 : 0.62)
  const [isEditing, setIsEditing] = useState(false)
  const [view, setView] = useState<MapViewMode>('route')

  const { setRate } = playback
  const distanceM = plan?.route.distanceM ?? 0
  useEffect(() => {
    setRate(playbackRate(view, distanceM))
  }, [setRate, view, distanceM])

  // The far moving view is only offered for vehicles
  if (view === 'follow' && trip.vehicleId === 'walk') setView('roof')

  function chooseView(next: MapViewMode) {
    setView(next)
    // On a phone the moving views need the screen; the verdict stays in sight on the sheet
    if (!isDesktop && next !== 'route') sheet.setSnap('peek')
  }

  function editFromBar() {
    setIsEditing(true)
    sheet.setSnap('full')
  }

  const hasTimeline = plan !== null && plan.samples.length > 0
  const wide = isDesktop && window.innerWidth >= 1024
  const insets: MapInsets = isDesktop
    ? { top: 84, right: 72, bottom: 128, left: (wide ? 424 : 364) + 40 }
    : { top: 76, right: 76, bottom: sheet.coveredPx + (hasTimeline ? 88 : 16), left: 32 }

  return (
    <div
      ref={rootRef}
      className="planner relative h-dvh w-full overflow-hidden bg-muted text-foreground"
    >
      <main aria-label="Route map" className="absolute inset-0">
        <MapView
          plan={plan}
          seatId={activeSeatId}
          vehicleId={trip.vehicleId}
          index={playback.index}
          onPick={handleMapPick}
          view={view}
          onViewChange={setView}
          insets={insets}
          start={from}
          end={to}
          subscribePlayback={playback.subscribe}
          getExactIndex={playback.getExactIndex}
        />

        {/* Phones: the way home, and the trip in a bar like a maps app */}
        <div className="slide-in-top absolute inset-x-2.5 top-2.5 z-10 flex md:hidden">
          <div className="flex min-w-0 items-center rounded-full bg-card shadow-[var(--float-shadow)]">
            <a
              href="/"
              aria-label="Back to the No-Fry Ride home page"
              className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ArrowLeft className="size-5" aria-hidden="true" />
              {!plan && 'Home'}
            </a>
            {plan && (
              <button
                type="button"
                onClick={editFromBar}
                aria-label="Change this trip"
                className="flex h-12 min-w-0 items-center gap-2 rounded-full pr-5 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="truncate">{from?.name}</span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{to?.name}</span>
              </button>
            )}
          </div>
        </div>

        {plan && (
          <div className="slide-in-top pointer-events-none absolute top-[68px] right-2.5 z-10 md:top-3 md:right-14">
            <ViewSwitch view={view} onFoot={trip.vehicleId === 'walk'} onChange={chooseView} />
          </div>
        )}

        {plan && isChase(view) && (
          <div className="pointer-events-none absolute top-[68px] left-2.5 z-10 md:top-20 md:left-[calc(var(--panel-w)+24px)] lg:top-3">
            <SunAngle
              samples={plan.samples}
              onFoot={trip.vehicleId === 'walk'}
              subscribePlayback={playback.subscribe}
              getExactIndex={playback.getExactIndex}
            />
          </div>
        )}

        {hasTimeline && (
          <div
            className={`planner-timeline pointer-events-none absolute right-14 left-2.5 z-20 flex justify-center md:right-3 md:bottom-8 md:left-[calc(var(--panel-w)+24px)] ${
              sheet.snap === 'full' ? 'max-md:invisible' : ''
            }`}
          >
            <Timeline plan={plan} seatId={activeSeatId} playback={playback} />
          </div>
        )}
      </main>

      {/* Phones: a sheet that slides up over the map. Wider screens: a floating panel. */}
      <aside
        aria-label="Trip planner controls"
        onFocusCapture={(event) => {
          // Typing needs the room the keyboard takes away
          if (!isDesktop && (event.target as HTMLElement).role === 'combobox') sheet.setSnap('full')
        }}
        className="planner-panel absolute inset-x-0 bottom-0 z-30 flex flex-col overflow-hidden rounded-t-3xl bg-background shadow-[var(--float-shadow)] md:inset-x-auto md:top-3 md:bottom-auto md:left-3 md:w-[var(--panel-w)] md:rounded-2xl"
      >
        <button
          type="button"
          {...sheet.handle}
          aria-expanded={sheet.snap === 'full'}
          aria-label={sheet.snap === 'half' ? 'Show more of the trip' : 'Show the map and the trip'}
          className="flex h-7 w-full shrink-0 cursor-grab touch-none items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-ring active:cursor-grabbing md:hidden"
        >
          <span className="h-1.5 w-11 rounded-full bg-input" />
        </button>
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <TripPanel
            trip={trip}
            places={places}
            placesLoading={placesLoading}
            placesError={placesError}
            isEditing={isEditing}
            onEditingChange={setIsEditing}
            subscribePlayback={playback.subscribe}
            getExactIndex={playback.getExactIndex}
          />
        </div>
      </aside>
    </div>
  )
}
