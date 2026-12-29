import { useCallback, useEffect, useRef, useState } from 'react'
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
import {
  blendCamera,
  chaseCamera,
  easeBearing,
  isChase,
  shortestTurn,
  type ChaseCamera,
  type MapInsets,
  type MapViewMode,
} from './views'
import './mapControls.css'

export interface MapViewProps {
  plan: TripPlan | null
  seatId: string | null
  vehicleId: VehicleId
  index: number
  onPick: (lngLat: LngLat) => void
  view: MapViewMode
  /** Called when the person moves the map by hand, and when a new trip should be shown whole. */
  onViewChange: (view: MapViewMode) => void
  /** Space covered by the panels around the map. */
  insets: MapInsets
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
const ROUTE_FIT_PITCH = 50
const CAMERA_GLIDE_MS = 1500
const NO_PADDING = { top: 0, right: 0, bottom: 0, left: 0 }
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
  padding: MapInsets,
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

  // fitBounds ignores how a tilted view spreads the near edge, so long routes can run off
  // screen. Try the camera, zoom out until every point is in view, then ease to the result.
  const before = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    padding: map.getPadding(),
  }
  // The panels are handled below, so the camera's own padding starts from nothing
  map.setPadding(NO_PADDING)
  const { clientWidth: width, clientHeight: height } = map.getContainer()
  map.fitBounds(bounds, { pitch: ROUTE_FIT_PITCH, bearing: 0, padding, maxZoom: 15, duration: 0 })
  const step = Math.max(1, Math.floor(coords.length / 200))
  for (let attempt = 0; attempt < 12; attempt++) {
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
    padding: NO_PADDING,
  }
  if (prefersReducedMotion()) return
  map.jumpTo(before)
  map.easeTo({ ...target, duration: 1100 })
}

export function MapView({
  plan,
  seatId,
  vehicleId,
  index,
  onPick,
  view,
  onViewChange,
  insets,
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
  const viewRef = useRef(view)
  const onViewChangeRef = useRef(onViewChange)
  const insetsRef = useRef(insets)
  const closeUpRef = useRef(false)
  /** The moving camera of the follow and roof views. */
  const chaseRef = useRef<{ bearing: number; steppedAt: number; from: ChaseCamera | null; glideStart: number; raf: number }>({
    bearing: 0,
    steppedAt: 0,
    from: null,
    glideStart: 0,
    raf: 0,
  })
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
    viewRef.current = view
    onViewChangeRef.current = onViewChange
    insetsRef.current = insets
  }, [plan, seatId, vehicleId, theme, isDesktop, start, end, startLabel, endLabel, onPick, view, onViewChange, insets])

  /** Moves the follow or roof camera one step. Returns false once it has nothing left to do. */
  const stepChase = useCallback((): boolean => {
    const map = mapRef.current
    const mode = viewRef.current
    const sample = planRef.current && interpolateSample(planRef.current.samples, exactIndexRef.current)
    if (!map || !sample || !isChase(mode)) return false

    const chase = chaseRef.current
    const now = performance.now()
    const still = prefersReducedMotion()
    chase.bearing = still
      ? sample.heading
      : easeBearing(chase.bearing, sample.heading, Math.min(100, now - chase.steppedAt))
    chase.steppedAt = now

    let camera = chaseCamera(mode, sample, chase.bearing)
    if (chase.from) {
      const progress = still ? 1 : (now - chase.glideStart) / CAMERA_GLIDE_MS
      camera = blendCamera(chase.from, camera, progress)
      if (progress >= 1) chase.from = null
    }
    const { top, right, bottom, left } = insetsRef.current
    // From the roof, keep the vehicle low so there is room above it for the sun
    const open = map.getContainer().clientHeight - top - bottom
    const extraTop = mode === 'roof' ? Math.max(0, open * 0.3) : 0
    map.jumpTo({ ...camera, padding: { top: top + extraTop, right, bottom, left } })
    return chase.from !== null || Math.abs(shortestTurn(chase.bearing, sample.heading)) > 0.3
  }, [])

  /** Keeps the camera gliding while playback is not already moving it every frame. */
  const runChase = useCallback(() => {
    const chase = chaseRef.current
    if (chase.raf) return
    const tick = () => {
      chase.raf = 0
      const alreadyMoved = performance.now() - chase.steppedAt < 5
      if (alreadyMoved || stepChase()) chase.raf = requestAnimationFrame(tick)
    }
    chase.raf = requestAnimationFrame(tick)
  }, [stepChase])

  const startChase = useCallback(() => {
    const map = mapRef.current
    if (!map) return
    map.stop()
    const { lng, lat } = map.getCenter()
    const chase = chaseRef.current
    chase.from = { center: [lng, lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }
    const sample = planRef.current && interpolateSample(planRef.current.samples, exactIndexRef.current)
    chase.bearing = sample?.heading ?? map.getBearing()
    chase.glideStart = performance.now()
    chase.steppedAt = 0
    runChase()
  }, [runChase])

  const applySampleAtIndex = useCallback((exactIndex: number) => {
    exactIndexRef.current = exactIndex
    const currentPlan = planRef.current
    const sample = currentPlan
      ? interpolateSample(currentPlan.samples, exactIndex)
      : null

    sunLayerRef.current?.setSample(sample)

    if (sample && isChase(viewRef.current)) {
      stepChase()
      runChase()
    }
  }, [stepChase, runChase])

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
    sunLayer.setCloseUp(closeUpRef.current)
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

      // Moving the map by hand always wins over the automatic views. Watching the raw input is
      // needed because a camera that moves every frame cancels MapLibre's own drag events.
      const release = () => {
        if (viewRef.current === 'free' || !planRef.current) return
        viewRef.current = 'free'
        onViewChangeRef.current('free')
      }
      const canvas = mapInstance.getCanvasContainer()
      let pressed: { x: number; y: number } | null = null
      canvas.addEventListener('wheel', release, { passive: true })
      canvas.addEventListener('pointerdown', (event) => {
        pressed = { x: event.clientX, y: event.clientY }
      })
      canvas.addEventListener('pointermove', (event) => {
        if (pressed && event.buttons && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 6) release()
      })
      for (const type of ['zoomstart', 'rotatestart', 'pitchstart'] as const) {
        mapInstance.on(type, (event) => {
          if (event.originalEvent) release()
        })
      }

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

        if (!planRef.current) mapInstance.jumpTo({ center: BICOL_CENTER, padding: insetsRef.current })
      }

      mapInstance.once('style.load', handleStyleReady)
      if (mapInstance.isStyleLoaded()) {
        handleStyleReady()
      }
    }

    void init()

    const chase = chaseRef.current
    return () => {
      cancelled = true
      cancelAnimationFrame(chase.raf)
      chase.raf = 0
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
      if (isChase(viewRef.current)) {
        startChase()
      } else {
        // Showing the whole route also runs below when the view changes
        if (viewRef.current === 'free') onViewChangeRef.current('route')
        else fitRouteOnMap(map, maplibre, plan, insetsRef.current)
      }
    }
    if (!plan) {
      lastFittedPlanRef.current = null
    }
  }, [plan, seatId, start, end, startLabel, endLabel, status, index, getExactIndex, applySampleAtIndex, startChase])

  // Switch camera when a view is chosen
  const shownViewRef = useRef<MapViewMode>(view)
  useEffect(() => {
    const map = mapRef.current
    const maplibre = maplibreRef.current
    if (!map || !maplibre || status !== 'ready' || shownViewRef.current === view) return
    shownViewRef.current = view
    // Looking around by hand keeps the vehicle as it was
    if (view !== 'free') closeUpRef.current = view === 'roof'
    sunLayerRef.current?.setCloseUp(closeUpRef.current)
    if (isChase(view)) startChase()
    else if (view === 'route' && planRef.current) {
      fitRouteOnMap(map, maplibre, planRef.current, insetsRef.current)
    }
  }, [view, status, startChase])

  // Keep the subject in the open part of the map when a panel grows or shrinks
  const { top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft } = insets
  useEffect(() => {
    const map = mapRef.current
    const maplibre = maplibreRef.current
    if (!map || !maplibre || status !== 'ready') return
    insetsRef.current = { top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft }
    if (isChase(viewRef.current)) startChase()
    else if (viewRef.current === 'route' && planRef.current) {
      fitRouteOnMap(map, maplibre, planRef.current, insetsRef.current)
    }
  }, [insetTop, insetRight, insetBottom, insetLeft, status, startChase])

  // With only one place chosen, move the map to its pin. A place picked on the map is already in view.
  const onlyPlace = start && end ? null : (start ?? end ?? null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !onlyPlace || onlyPlace.kind === 'pin') return
    map.easeTo({
      center: onlyPlace.coord,
      zoom: Math.max(map.getZoom(), CHOSEN_PLACE_ZOOM),
      padding: insetsRef.current,
      duration: prefersReducedMotion() ? 0 : 1200,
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
          {MAP_ATTRIBUTION.replace(/<[^>]+>/g, '')}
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
          className="pointer-events-none absolute top-32 left-2.5 z-10 max-w-[200px] rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground shadow-xs md:top-20 md:right-3 md:left-auto"
        >
          Map tiles not installed yet. Showing route and sun view on a plain background.
        </div>
      )}
    </div>
  )
}
