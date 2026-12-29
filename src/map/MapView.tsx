import { useCallback, useEffect, useRef, useState } from 'react'
import { Crosshair } from 'lucide-react'
import type * as maplibregl from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type * as THREE from 'three'
import type { Place, TripPlan } from '@/core/api'
import type { LngLat, VehicleId } from '@/core/types'
import { interpolateSample, type PlaybackFrameListener } from '@/hooks/usePlayback'
import {
  BICOL_MAP_BOUNDS,
  checkMapDataAvailability,
  registerBicolProtocol,
  type MapDataAvailability,
} from './bundleProtocol'
import {
  ROUTE_ENDPOINT_CIRCLE_LAYER_ID,
  updateRouteLayers,
} from './routeLayer'
import { buildStyle, MAP_ATTRIBUTION, type MapTheme } from './style'
import { createSunLayer, SUN_LAYER_ID, type SunLayerController } from './sunLayer'
import './mapControls.css'

export interface MapViewProps {
  plan: TripPlan | null
  seatId: string | null
  vehicleId: VehicleId
  index: number
  onPick: (lngLat: LngLat) => void
  /** The chosen places; each gets a pin straight away, before a route exists. */
  start?: Place | null
  end?: Place | null
  /** Optional imperative frame subscription so playback never triggers React re-renders. */
  subscribePlayback?: (listener: PlaybackFrameListener) => () => void
  /** Optional ref reader for the current fractional playback index. */
  getExactIndex?: () => number
}

const BICOL_CENTER: LngLat = [123.45, 13.35]
const DEFAULT_ZOOM = 8.2
const CHOSEN_PLACE_ZOOM = 11
const ROUTE_FIT_PITCH = 55
const DESKTOP_MEDIA_QUERY = '(min-width: 768px)'

type MapStatus = 'loading' | 'ready' | 'no-webgl'

function detectTheme(): MapTheme {
  if (typeof document !== 'undefined') {
    if (document.documentElement.classList.contains('dark')) return 'dark'
    if (document.documentElement.classList.contains('light')) return 'light'
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'light'
}

function detectDesktop(): boolean {
  if (typeof window === 'undefined') return true
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(DESKTOP_MEDIA_QUERY).matches
  }
  return window.innerWidth >= 768
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function isWebGLSupported(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    return Boolean(gl)
  } catch {
    return false
  }
}

function getOrigin(): string {
  if (typeof window === 'undefined') return ''
  const origin = window.location?.origin
  return origin && origin !== 'null' ? origin : ''
}

function fitRouteOnMap(
  map: maplibregl.Map,
  maplibre: typeof maplibregl,
  plan: TripPlan,
): void {
  const coords =
    plan.route.coords.length >= 2
      ? plan.route.coords
      : plan.samples.map((s): LngLat => [s.lng, s.lat])

  if (coords.length === 0) return

  const bounds = new maplibre.LngLatBounds(coords[0], coords[0])
  for (let i = 1; i < coords.length; i++) {
    bounds.extend(coords[i])
  }

  const isDesktop = detectDesktop()
  const padding = isDesktop
    ? { top: 72, right: 96, bottom: 128, left: 72 }
    : { top: 60, right: 32, bottom: 84, left: 32 }

  // The map strip on phones grows when a trip appears; measure the new size before framing
  map.resize()

  // fitBounds ignores how a tilted view spreads the near edge, so long routes can run off
  // screen. Try the camera, zoom out until every point is in view, then ease to the result.
  const before = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  }
  const { clientWidth: width, clientHeight: height } = map.getContainer()
  map.fitBounds(bounds, { pitch: ROUTE_FIT_PITCH, padding, maxZoom: 15, duration: 0 })
  const step = Math.max(1, Math.floor(coords.length / 200))
  for (let attempt = 0; attempt < 8; attempt++) {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < coords.length; i += step) {
      const p = map.project(coords[Math.min(i, coords.length - 1)])
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
    const last = map.project(coords[coords.length - 1])
    minX = Math.min(minX, last.x)
    maxX = Math.max(maxX, last.x)
    minY = Math.min(minY, last.y)
    maxY = Math.max(maxY, last.y)

    // Centre what is visible, then check whether it fits.
    const dx = (minX + maxX) / 2 - (padding.left + width - padding.right) / 2
    const dy = (minY + maxY) / 2 - (padding.top + height - padding.bottom) / 2
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) map.panBy([dx, dy], { duration: 0 })
    const fits =
      maxX - minX <= width - padding.left - padding.right &&
      maxY - minY <= height - padding.top - padding.bottom
    if (fits && Math.abs(dx) <= 24 && Math.abs(dy) <= 24) break
    if (!fits) map.jumpTo({ zoom: map.getZoom() - 0.25 })
  }
  const target = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  }
  if (prefersReducedMotion()) return
  map.jumpTo(before)
  map.easeTo({ ...target, duration: 700 })
}

export function MapView({
  plan,
  seatId,
  vehicleId,
  index,
  onPick,
  start,
  end,
  subscribePlayback,
  getExactIndex,
}: MapViewProps) {
  const startLabel = start?.name
  const endLabel = end?.name
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [status, setStatus] = useState<MapStatus>(() =>
    isWebGLSupported() ? 'loading' : 'no-webgl',
  )
  const [tilesMissing, setTilesMissing] = useState(false)
  const [theme, setTheme] = useState<MapTheme>(detectTheme)
  const [isDesktop, setIsDesktop] = useState<boolean>(detectDesktop)
  const [followingState, setFollowingState] = useState(false)
  const following = followingState && plan !== null

  // Imperative refs so animation frames and map callbacks never force React re-renders
  const mapRef = useRef<maplibregl.Map | null>(null)
  const maplibreRef = useRef<typeof maplibregl | null>(null)
  const threeRef = useRef<typeof THREE | null>(null)
  const sunLayerRef = useRef<SunLayerController | null>(null)
  const navControlRef = useRef<maplibregl.IControl | null>(null)
  const attribControlRef = useRef<maplibregl.IControl | null>(null)
  const availabilityRef = useRef<MapDataAvailability>({
    hasVectorTiles: false,
    hasTerrain: false,
    bundles: null,
  })

  const planRef = useRef(plan)
  const seatIdRef = useRef(seatId)
  const vehicleIdRef = useRef(vehicleId)
  const themeRef = useRef(theme)
  const isDesktopRef = useRef(isDesktop)
  const labelsRef = useRef({ start: startLabel, end: endLabel })
  const chosenRef = useRef({ start: start?.coord, end: end?.coord })
  const onPickRef = useRef(onPick)
  const followingRef = useRef(following)
  const exactIndexRef = useRef(index)
  const lastFittedPlanRef = useRef<TripPlan | null>(null)

  useEffect(() => {
    planRef.current = plan
    seatIdRef.current = seatId
    vehicleIdRef.current = vehicleId
    themeRef.current = theme
    isDesktopRef.current = isDesktop
    labelsRef.current = { start: startLabel, end: endLabel }
    chosenRef.current = { start: start?.coord, end: end?.coord }
    onPickRef.current = onPick
    followingRef.current = following
  }, [plan, seatId, vehicleId, theme, isDesktop, start, end, startLabel, endLabel, onPick, following])

  const applySampleAtIndex = useCallback((exactIndex: number) => {
    exactIndexRef.current = exactIndex
    const currentPlan = planRef.current
    const sample = currentPlan
      ? interpolateSample(currentPlan.samples, exactIndex)
      : null

    sunLayerRef.current?.setSample(sample)

    if (followingRef.current && sample && mapRef.current) {
      mapRef.current.jumpTo({ center: [sample.lng, sample.lat] })
    }
  }, [])

  const syncControls = useCallback(
    (map: maplibregl.Map, maplibre: typeof maplibregl, desktop: boolean) => {
      if (attribControlRef.current) {
        map.removeControl(attribControlRef.current)
        attribControlRef.current = null
      }
      const attrib = new maplibre.AttributionControl({
        compact: !desktop,
        customAttribution: MAP_ATTRIBUTION,
      })
      attribControlRef.current = attrib
      map.addControl(attrib, 'bottom-right')
      if (!desktop) {
        // MapLibre opens compact credits at first; on a phone that covers the timeline.
        const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')
        credits?.classList.remove('maplibregl-compact-show')
        credits?.removeAttribute('open')
      }

      if (desktop && !navControlRef.current) {
        const nav = new maplibre.NavigationControl({ visualizePitch: true })
        navControlRef.current = nav
        map.addControl(nav, 'top-right')
      } else if (!desktop && navControlRef.current) {
        map.removeControl(navControlRef.current)
        navControlRef.current = null
      }
    },
    [],
  )

  const attachOverlayLayers = useCallback((map: maplibregl.Map) => {
    const maplibre = maplibreRef.current
    const Three = threeRef.current
    if (!maplibre || !Three) return

    updateRouteLayers(
      map,
      planRef.current,
      seatIdRef.current,
      themeRef.current,
      labelsRef.current,
      chosenRef.current,
    )

    if (map.getLayer(SUN_LAYER_ID)) {
      map.removeLayer(SUN_LAYER_ID)
    }

    const currentSample = planRef.current
      ? interpolateSample(planRef.current.samples, exactIndexRef.current)
      : null

    const sunLayer = createSunLayer(Three, maplibre, {
      vehicleId: vehicleIdRef.current,
      theme: themeRef.current,
      sample: currentSample,
    })
    sunLayerRef.current = sunLayer

    // Insert the 3D vehicle & sun above the route line but beneath A/B pins & labels
    // so the 64px vehicle never obscures the start marker's label.
    const beforeId = map.getLayer(ROUTE_ENDPOINT_CIRCLE_LAYER_ID)
      ? ROUTE_ENDPOINT_CIRCLE_LAYER_ID
      : undefined
    map.addLayer(sunLayer, beforeId)
  }, [])

  // Follow system light/dark theme changes and root class toggles
  useEffect(() => {
    if (typeof window === 'undefined') return
    const sync = () => setTheme(detectTheme())

    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null
    mq?.addEventListener('change', sync)

    const observer =
      typeof MutationObserver !== 'undefined' && typeof document !== 'undefined'
        ? new MutationObserver(sync)
        : null
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })

    return () => {
      mq?.removeEventListener('change', sync)
      observer?.disconnect()
    }
  }, [])

  // Track desktop (>=768px) vs phone (<768px) breakpoint for responsive controls
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const mq = window.matchMedia(DESKTOP_MEDIA_QUERY)
    const onChange = (event: MediaQueryListEvent) => {
      setIsDesktop(event.matches)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Dynamically import MapLibre + Three.js and initialize the 3D map once on mount
  useEffect(() => {
    if (!isWebGLSupported()) return
    const container = containerRef.current
    if (!container) return

    let cancelled = false
    let mapInstance: maplibregl.Map | null = null

    async function init() {
      const origin = getOrigin()
      const [maplibreMod, , threeMod, availability] = await Promise.all([
        import('maplibre-gl'),
        import('maplibre-gl/dist/maplibre-gl.css'),
        import('three'),
        checkMapDataAvailability(origin),
      ])

      if (cancelled || !containerRef.current) return

      const maplibre = (
        'Map' in maplibreMod ? maplibreMod : (maplibreMod as { default: typeof maplibregl }).default
      ) as typeof maplibregl

      // The bundler moves MapLibre's files, so it cannot find its worker by itself.
      maplibre.setWorkerUrl(maplibreWorkerUrl)
      maplibreRef.current = maplibre
      threeRef.current = threeMod
      availabilityRef.current = availability
      setTilesMissing(!availability.hasVectorTiles)

      registerBicolProtocol(maplibre, {
        baseUrl: origin,
        bundles: availability.bundles,
      })

      const style = buildStyle(themeRef.current, {
        baseUrl: origin,
        hasVectorTiles: availability.hasVectorTiles,
        hasTerrain: availability.hasTerrain,
      })

      try {
        mapInstance = new maplibre.Map({
          container: containerRef.current,
          style,
          center: BICOL_CENTER,
          zoom: DEFAULT_ZOOM,
          minZoom: 7,
          maxZoom: 17,
          pitch: 40,
          maxPitch: 75,
          maxBounds: BICOL_MAP_BOUNDS,
          attributionControl: false,
        })
      } catch {
        if (!cancelled) setStatus('no-webgl')
        return
      }

      mapRef.current = mapInstance
      syncControls(mapInstance, maplibre, isDesktopRef.current)

      mapInstance.on('click', (event) => {
        onPickRef.current([event.lngLat.lng, event.lngLat.lat])
      })

      // Release follow mode if the user manually pans the map
      mapInstance.on('dragstart', () => {
        if (followingRef.current) {
          followingRef.current = false
          setFollowingState(false)
        }
      })

      // Swallow missing-tile errors gracefully so the app stays usable
      mapInstance.on('error', () => {
        // Missing map assets are already surfaced by the availability banner.
      })

      // Mark ready as soon as the style is loaded (do not block on slow tiles via 'load')
      let styleReadyHandled = false
      const handleStyleReady = () => {
        if (styleReadyHandled || cancelled || !mapInstance) return
        styleReadyHandled = true

        attachOverlayLayers(mapInstance)
        setStatus('ready')

        if (planRef.current && lastFittedPlanRef.current !== planRef.current) {
          lastFittedPlanRef.current = planRef.current
          fitRouteOnMap(mapInstance, maplibre, planRef.current)
        }
      }

      mapInstance.once('style.load', handleStyleReady)
      if (mapInstance.isStyleLoaded()) {
        handleStyleReady()
      }
    }

    void init()

    return () => {
      cancelled = true
      if (sunLayerRef.current) {
        sunLayerRef.current.dispose()
        sunLayerRef.current = null
      }
      navControlRef.current = null
      attribControlRef.current = null
      if (mapInstance) {
        mapInstance.remove()
      }
      mapRef.current = null
    }
  }, [attachOverlayLayers, syncControls])

  // Update zoom buttons and compact attribution mode when crossing the 768px breakpoint
  useEffect(() => {
    const map = mapRef.current
    const maplibre = maplibreRef.current
    if (!map || !maplibre || status !== 'ready') return
    syncControls(map, maplibre, isDesktop)
  }, [isDesktop, status, syncControls])

  // Switch basemap style and re-read theme CSS variables when system theme changes
  const appliedThemeRef = useRef<MapTheme>(theme)
  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || appliedThemeRef.current === theme) return
    appliedThemeRef.current = theme

    const origin = getOrigin()
    const nextStyle = buildStyle(theme, {
      baseUrl: origin,
      hasVectorTiles: availabilityRef.current.hasVectorTiles,
      hasTerrain: availabilityRef.current.hasTerrain,
    })

    map.once('style.load', () => {
      attachOverlayLayers(map)
    })
    map.setStyle(nextStyle)
  }, [theme, status, attachOverlayLayers])

  // Update route layers and fit camera when plan, seat, or endpoint labels change
  useEffect(() => {
    const map = mapRef.current
    const maplibre = maplibreRef.current
    if (!map || !maplibre || status !== 'ready') return

    updateRouteLayers(
      map,
      plan,
      seatId,
      themeRef.current,
      { start: startLabel, end: endLabel },
      { start: start?.coord, end: end?.coord },
    )

    const nextIdx = getExactIndex ? getExactIndex() : index
    applySampleAtIndex(nextIdx)

    if (plan && lastFittedPlanRef.current !== plan) {
      lastFittedPlanRef.current = plan
      fitRouteOnMap(map, maplibre, plan)
    }
    if (!plan) {
      lastFittedPlanRef.current = null
    }
  }, [plan, seatId, start, end, startLabel, endLabel, status, index, getExactIndex, applySampleAtIndex])

  // With only one place chosen, move the map to its pin. A place picked on the map is already in view.
  const onlyPlace = start && end ? null : (start ?? end ?? null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !onlyPlace || onlyPlace.kind === 'pin') return
    map.easeTo({
      center: onlyPlace.coord,
      zoom: Math.max(map.getZoom(), CHOSEN_PLACE_ZOOM),
      duration: prefersReducedMotion() ? 0 : 700,
    })
  }, [onlyPlace, status])

  // Update 3D vehicle model when vehicle type changes
  useEffect(() => {
    sunLayerRef.current?.setVehicle(vehicleId)
  }, [vehicleId])

  // Sync discrete index prop changes (scrubbing, keyboard stepping, external control)
  useEffect(() => {
    applySampleAtIndex(index)
  }, [index, applySampleAtIndex])

  // Subscribe directly to 60fps playback frames without React state updates
  useEffect(() => {
    if (!subscribePlayback) return
    return subscribePlayback(applySampleAtIndex)
  }, [subscribePlayback, applySampleAtIndex])

  function toggleFollow() {
    if (!plan) return
    const next = !following
    followingRef.current = next
    setFollowingState(next)

    if (next && mapRef.current) {
      const sample = interpolateSample(
        plan.samples,
        getExactIndex ? getExactIndex() : exactIndexRef.current,
      )
      if (sample) {
        mapRef.current.easeTo({
          center: [sample.lng, sample.lat],
          duration: prefersReducedMotion() ? 0 : 350,
        })
      }
    }
  }

  if (status === 'no-webgl') {
    return (
      <div
        data-slot="map"
        className="relative flex size-full flex-col items-center justify-center bg-muted p-6 text-center text-foreground"
      >
        <p className="max-w-sm text-sm font-medium">
          3D map unavailable: WebGL is not enabled in this browser.
        </p>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
          Your trip verdict and seat map still work normally.
        </p>
        <p className="absolute right-3 bottom-2 text-[11px] text-muted-foreground">
          {MAP_ATTRIBUTION}
        </p>
      </div>
    )
  }

  return (
    <div data-slot="map" className="relative size-full overflow-hidden bg-muted">
      <div
        ref={containerRef}
        className="size-full"
        aria-label="Interactive 3D map of Bicol"
      />

      {status === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-muted/60 text-xs font-medium text-muted-foreground"
        >
          Loading map...
        </div>
      )}

      {status === 'ready' && tilesMissing && (
        <div
          role="status"
          className="pointer-events-none absolute top-14 left-2.5 z-10 max-w-xs rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground shadow-xs md:top-3 md:left-3"
        >
          Map tiles not installed yet. Showing route and sun view on a plain background.
        </div>
      )}

      {status === 'ready' && (
        <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 flex items-center gap-2 md:top-3 md:right-14">
          <button
            type="button"
            disabled={!plan}
            onClick={toggleFollow}
            aria-pressed={following}
            aria-label={following ? 'Stop following vehicle' : 'Follow vehicle'}
            className={`pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45 ${
              following
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-card-foreground hover:bg-accent'
            }`}
          >
            <Crosshair className="size-3.5" aria-hidden="true" />
            <span>{following ? 'Following' : 'Follow'}</span>
          </button>
        </div>
      )}
    </div>
  )
}
