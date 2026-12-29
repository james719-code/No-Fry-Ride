import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { exposureStep, type ExposureStep } from '@/components/seatMapUtils'
import type { TripPlan } from '@/core/api'
import type { LngLat, Sample } from '@/core/types'
import { syncExcludedPlaceLabels, type MapTheme } from './style'

export type { ExposureStep }

export const ROUTE_LINE_SOURCE_ID = 'route-line'
export const ROUTE_ENDPOINTS_SOURCE_ID = 'route-endpoints'
export const ROUTE_CASING_LAYER_ID = 'route-casing'
export const ROUTE_ROAD_LAYER_ID = 'route-road'
export const ROUTE_FERRY_LAYER_ID = 'route-ferry'
export const ROUTE_ENDPOINT_CIRCLE_LAYER_ID = 'route-endpoint-circles'
export const ROUTE_ENDPOINT_BADGE_LAYER_ID = 'route-endpoint-badges'
export const ROUTE_ENDPOINT_LABEL_LAYER_ID = 'route-endpoint-labels'

export type ExposureScale = Record<ExposureStep, string>

export interface RoutePalette {
  steps: ExposureScale
  ferry: string
  casing: string
  pinStartFill: string
  pinEndFill: string
  pinStroke: string
  pinBadgeText: string
  labelText: string
  labelHalo: string
}

export interface MergedRouteSegment {
  coords: LngLat[]
  color: string
  step: ExposureStep | null
  ferry: boolean
  startIndex: number
  endIndex: number
}

interface RouteLineFeature {
  type: 'Feature'
  properties: {
    color: string
    step: number
    ferry: boolean
  }
  geometry: {
    type: 'LineString'
    coordinates: LngLat[]
  }
}

interface RouteEndpointFeature {
  type: 'Feature'
  properties: {
    kind: 'start' | 'end'
    badge: 'A' | 'B'
    label: string
    labelOffset: [number, number]
    labelAnchor: 'top' | 'bottom'
  }
  geometry: {
    type: 'Point'
    coordinates: LngLat
  }
}

export interface RouteGeoJSONBundle {
  line: {
    type: 'FeatureCollection'
    features: RouteLineFeature[]
  }
  endpoints: {
    type: 'FeatureCollection'
    features: RouteEndpointFeature[]
  }
}

const DEFAULT_LIGHT_PALETTE: RoutePalette = {
  steps: {
    1: '#156E7D',
    2: '#5BA8B3',
    3: '#F5E58C',
    4: '#F0B43C',
    5: '#D97B12',
  },
  ferry: '#717B88',
  casing: '#FFFFFF',
  pinStartFill: '#156E7D',
  pinEndFill: '#1F2733',
  pinStroke: '#FFFFFF',
  pinBadgeText: '#FFFFFF',
  labelText: '#131C1E',
  labelHalo: '#FFFFFF',
}

const DEFAULT_DARK_PALETTE: RoutePalette = {
  steps: {
    1: '#2D93A5',
    2: '#62B3BE',
    3: '#EFE08B',
    4: '#ECB13E',
    5: '#E88F19',
  },
  ferry: '#95A2B3',
  casing: '#08131A',
  pinStartFill: '#2D93A5',
  pinEndFill: '#F3F1EC',
  pinStroke: '#0B1821',
  pinBadgeText: '#FFFFFF',
  labelText: '#F5F7F4',
  labelHalo: '#08131A',
}

const EXPOSURE_STEPS: readonly ExposureStep[] = [1, 2, 3, 4, 5]

/**
 * Pure mapping from an exposure fraction (0..1) onto the planner's 5-step
 * shade-to-sun scale (1 = shade, 5 = full sun), using the exact cut points
 * shared with the seat map (`seatMapUtils.exposureStep`).
 */
export function exposureToStep(exposure: number): ExposureStep {
  if (!Number.isFinite(exposure) || exposure <= 0) return 1
  return exposureStep(exposure, 1)
}

export type ExposureStatusLabel = 'Ferry' | 'Shade' | 'Partly in sun' | 'In sun'

export interface ExposureStatusInfo {
  label: ExposureStatusLabel
  step: ExposureStep | null
  colorVar: string
}

/**
 * Maps a sample's ferry flag and exposure onto the timeline status label and colour:
 * - Ferry -> "Ferry"
 * - Step 1 (including exact 0) -> "Shade"
 * - Steps 2 & 3 -> "Partly in sun"
 * - Steps 4 & 5 -> "In sun"
 */
export function getExposureStatus(
  ferry: boolean,
  exposure: number,
): ExposureStatusInfo {
  if (ferry) {
    return {
      label: 'Ferry',
      step: null,
      colorVar: 'var(--muted-foreground)',
    }
  }
  const step = exposureToStep(exposure)
  const label: ExposureStatusLabel =
    step === 1 ? 'Shade' : step <= 3 ? 'Partly in sun' : 'In sun'
  return {
    label,
    step,
    colorVar: `var(--exposure-${step})`,
  }
}

function isValidCssColor(value: string): boolean {
  const trimmed = value.trim()
  return (
    /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed) ||
    /^rgba?\(/i.test(trimmed) ||
    /^oklch\(/i.test(trimmed) ||
    /^hsl\(/i.test(trimmed)
  )
}

function isDocumentDark(): boolean {
  if (typeof document === 'undefined') return false
  if (document.documentElement.classList.contains('dark')) return true
  if (document.documentElement.classList.contains('light')) return false
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return false
}

/**
 * Reads `--exposure-1` through `--exposure-5` from CSS custom properties on `:root`,
 * falling back to theme defaults when unavailable or mid-transition.
 */
export function readRoutePalette(theme: MapTheme = 'light'): RoutePalette {
  const fallback = theme === 'dark' ? DEFAULT_DARK_PALETTE : DEFAULT_LIGHT_PALETTE
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return fallback
  }

  // Only read live document CSS variables when the document's active theme matches `theme`.
  const docTheme: MapTheme = isDocumentDark() ? 'dark' : 'light'
  if (docTheme !== theme) {
    return fallback
  }

  const styles = getComputedStyle(document.documentElement)
  const steps: ExposureScale = { ...fallback.steps }
  for (const step of EXPOSURE_STEPS) {
    const raw = styles.getPropertyValue(`--exposure-${step}`).trim()
    if (isValidCssColor(raw)) {
      steps[step] = raw
    }
  }

  return {
    ...fallback,
    steps,
  }
}

function sameCoord(a: LngLat, b: LngLat): boolean {
  return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9
}

function pushUnique(coords: LngLat[], point: LngLat): void {
  const last = coords[coords.length - 1]
  if (!last || !sameCoord(last, point)) {
    coords.push(point)
  }
}

function midpoint(a: Sample, b: Sample): LngLat {
  return [(a.lng + b.lng) / 2, (a.lat + b.lat) / 2]
}

/**
 * Pure function that maps each sample to its 5-step exposure colour (or ferry grey)
 * and merges consecutive samples in the same step into a single continuous polyline
 * segment with shared boundary vertices.
 */
export function mergeRouteSegments(
  samples: Sample[],
  exposures: readonly number[],
  palette: { steps: ExposureScale; ferry?: string },
  endpoints?: { start?: LngLat; end?: LngLat },
): MergedRouteSegment[] {
  const count = samples.length
  if (count === 0) return []

  const ferryColor = palette.ferry ?? DEFAULT_LIGHT_PALETTE.ferry
  const sampleMeta = (
    i: number,
  ): { color: string; step: ExposureStep | null; ferry: boolean } => {
    const s = samples[i]
    if (s.ferry) {
      return { color: ferryColor, step: null, ferry: true }
    }
    const step = exposureToStep(exposures[i] ?? 0)
    return {
      color: palette.steps[step],
      step,
      ferry: false,
    }
  }

  const runs: Array<{
    startIndex: number
    endIndex: number
    color: string
    step: ExposureStep | null
    ferry: boolean
  }> = []
  let current = sampleMeta(0)
  let runStart = 0

  for (let i = 1; i < count; i++) {
    const next = sampleMeta(i)
    if (next.ferry !== current.ferry || next.step !== current.step) {
      runs.push({
        startIndex: runStart,
        endIndex: i - 1,
        color: current.color,
        step: current.step,
        ferry: current.ferry,
      })
      runStart = i
      current = next
    }
  }
  runs.push({
    startIndex: runStart,
    endIndex: count - 1,
    color: current.color,
    step: current.step,
    ferry: current.ferry,
  })

  const segments: MergedRouteSegment[] = []

  for (const run of runs) {
    const coords: LngLat[] = []

    if (run.startIndex === 0) {
      if (endpoints?.start) pushUnique(coords, endpoints.start)
    } else {
      pushUnique(coords, midpoint(samples[run.startIndex - 1], samples[run.startIndex]))
    }

    for (let i = run.startIndex; i <= run.endIndex; i++) {
      pushUnique(coords, [samples[i].lng, samples[i].lat])
    }

    if (run.endIndex === count - 1) {
      if (endpoints?.end) pushUnique(coords, endpoints.end)
    } else {
      pushUnique(coords, midpoint(samples[run.endIndex], samples[run.endIndex + 1]))
    }

    if (coords.length === 1) {
      coords.push(coords[0])
    }

    segments.push({
      coords,
      color: run.color,
      step: run.step,
      ferry: run.ferry,
      startIndex: run.startIndex,
      endIndex: run.endIndex,
    })
  }

  return segments
}

/** Finds the exposure array for the chosen seat (falling back to bestSeatId or first passenger seat). */
export function resolveSeatExposure(
  plan: TripPlan,
  seatId: string | null,
): number[] {
  const targetId = seatId ?? plan.result.bestSeatId
  const found =
    plan.result.seats.find((s) => s.seatId === targetId) ??
    plan.result.seats.find((s) => s.seatId === plan.result.bestSeatId) ??
    plan.result.seats[0]
  return found ? found.exposure : []
}

function headingGoesNorth(headingDeg: number): boolean {
  return Math.cos((headingDeg * Math.PI) / 180) >= 0
}

/** Places picked in the form or on the map, before a route exists. */
export interface ChosenPlaces {
  start?: LngLat
  end?: LngLat
}

function chosenPlacePins(
  chosen: ChosenPlaces | undefined,
  labels: { start?: string; end?: string } | undefined,
): RouteEndpointFeature[] {
  const pin = (kind: 'start' | 'end', coordinates: LngLat): RouteEndpointFeature => ({
    type: 'Feature',
    properties: {
      kind,
      badge: kind === 'start' ? 'A' : 'B',
      label: labels?.[kind] || (kind === 'start' ? 'Start' : 'End'),
      labelOffset: [0, 1.8],
      labelAnchor: 'top',
    },
    geometry: { type: 'Point', coordinates },
  })
  return [
    ...(chosen?.start ? [pin('start', chosen.start)] : []),
    ...(chosen?.end ? [pin('end', chosen.end)] : []),
  ]
}

/** Builds GeoJSON FeatureCollections for the 5-step coloured route line and A/B pins. */
export function buildRouteGeoJSON(
  plan: TripPlan | null,
  seatId: string | null,
  palette: RoutePalette,
  labels?: { start?: string; end?: string },
  chosen?: ChosenPlaces,
): RouteGeoJSONBundle {
  if (!plan || plan.samples.length === 0) {
    return {
      line: { type: 'FeatureCollection', features: [] },
      endpoints: { type: 'FeatureCollection', features: chosenPlacePins(chosen, labels) },
    }
  }

  const routeCoords = plan.route.coords
  const startCoord: LngLat =
    routeCoords[0] ?? [plan.samples[0].lng, plan.samples[0].lat]
  const endCoord: LngLat =
    routeCoords[routeCoords.length - 1] ?? [
      plan.samples[plan.samples.length - 1].lng,
      plan.samples[plan.samples.length - 1].lat,
    ]

  const exposures = resolveSeatExposure(plan, seatId)
  const merged = mergeRouteSegments(plan.samples, exposures, palette, {
    start: startCoord,
    end: endCoord,
  })

  const lineFeatures: RouteLineFeature[] = merged.map((seg) => ({
    type: 'Feature',
    properties: {
      color: seg.color,
      step: seg.step ?? 0,
      ferry: seg.ferry,
    },
    geometry: {
      type: 'LineString',
      coordinates: seg.coords,
    },
  }))

  // Place A label opposite the departure heading so the 64px vehicle never sits on top of it,
  // and place B label past the end of the route.
  const startLeavesNorth = headingGoesNorth(plan.samples[0].heading)
  const endArrivesNorth = headingGoesNorth(plan.samples[plan.samples.length - 1].heading)

  const endpointFeatures: RouteEndpointFeature[] = [
    {
      type: 'Feature',
      properties: {
        kind: 'start',
        badge: 'A',
        label: labels?.start || 'Start',
        labelOffset: startLeavesNorth ? [0, 2.5] : [0, -2.5],
        labelAnchor: startLeavesNorth ? 'top' : 'bottom',
      },
      geometry: {
        type: 'Point',
        coordinates: startCoord,
      },
    },
    {
      type: 'Feature',
      properties: {
        kind: 'end',
        badge: 'B',
        label: labels?.end || 'End',
        labelOffset: endArrivesNorth ? [0, -1.8] : [0, 1.8],
        labelAnchor: endArrivesNorth ? 'bottom' : 'top',
      },
      geometry: {
        type: 'Point',
        coordinates: endCoord,
      },
    },
  ]

  return {
    line: { type: 'FeatureCollection', features: lineFeatures },
    endpoints: { type: 'FeatureCollection', features: endpointFeatures },
  }
}

const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] }

/** Adds route line and A/B pin layers to a MapLibre map if not already present. */
export function ensureRouteLayers(map: MapLibreMap, theme: MapTheme): void {
  const palette = readRoutePalette(theme)

  if (!map.getSource(ROUTE_LINE_SOURCE_ID)) {
    map.addSource(ROUTE_LINE_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_FC,
    })
  }

  if (!map.getSource(ROUTE_ENDPOINTS_SOURCE_ID)) {
    map.addSource(ROUTE_ENDPOINTS_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_FC,
    })
  }

  if (!map.getLayer(ROUTE_CASING_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_CASING_LAYER_ID,
      type: 'line',
      source: ROUTE_LINE_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.casing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 9.5, 13, 11.5, 16, 13.5],
        'line-opacity': 0.96,
      },
    })
  }

  if (!map.getLayer(ROUTE_ROAD_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_ROAD_LAYER_ID,
      type: 'line',
      source: ROUTE_LINE_SOURCE_ID,
      filter: ['!=', ['get', 'ferry'], true],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 5.5, 13, 6.5, 16, 8],
      },
    })
  }

  if (!map.getLayer(ROUTE_FERRY_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_FERRY_LAYER_ID,
      type: 'line',
      source: ROUTE_LINE_SOURCE_ID,
      filter: ['==', ['get', 'ferry'], true],
      layout: {
        'line-cap': 'butt',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 4.5, 13, 5.5, 16, 6.5],
        'line-dasharray': [2, 2],
      },
    })
  }

  if (!map.getLayer(ROUTE_ENDPOINT_CIRCLE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_ENDPOINT_CIRCLE_LAYER_ID,
      type: 'circle',
      source: ROUTE_ENDPOINTS_SOURCE_ID,
      paint: {
        'circle-radius': 11.5,
        'circle-color': [
          'match',
          ['get', 'kind'],
          'start',
          palette.pinStartFill,
          palette.pinEndFill,
        ],
        'circle-stroke-color': palette.pinStroke,
        'circle-stroke-width': 2.5,
      },
    })
  }

  if (!map.getLayer(ROUTE_ENDPOINT_BADGE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_ENDPOINT_BADGE_LAYER_ID,
      type: 'symbol',
      source: ROUTE_ENDPOINTS_SOURCE_ID,
      layout: {
        'text-field': ['get', 'badge'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 12,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': [
          'match',
          ['get', 'kind'],
          'end',
          theme === 'dark' ? '#141C27' : '#FFFFFF',
          palette.pinBadgeText,
        ],
      },
    })
  }

  if (!map.getLayer(ROUTE_ENDPOINT_LABEL_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_ENDPOINT_LABEL_LAYER_ID,
      type: 'symbol',
      source: ROUTE_ENDPOINTS_SOURCE_ID,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 13,
        'text-offset': ['get', 'labelOffset'],
        'text-anchor': ['get', 'labelAnchor'],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': palette.labelText,
        'text-halo-color': palette.labelHalo,
        'text-halo-width': 2.4,
      },
    })
  }
}

/** Updates route GeoJSON data, paint theme, and base-map place deduplication filters. */
export function updateRouteLayers(
  map: MapLibreMap,
  plan: TripPlan | null,
  seatId: string | null,
  theme: MapTheme,
  labels?: { start?: string; end?: string },
  chosen?: ChosenPlaces,
): void {
  ensureRouteLayers(map, theme)
  const palette = readRoutePalette(theme)
  const bundle = buildRouteGeoJSON(plan, seatId, palette, labels, chosen)

  const lineSource = map.getSource(ROUTE_LINE_SOURCE_ID) as GeoJSONSource | undefined
  if (lineSource) {
    lineSource.setData(bundle.line)
  }

  const endpointSource = map.getSource(ROUTE_ENDPOINTS_SOURCE_ID) as
    | GeoJSONSource
    | undefined
  if (endpointSource) {
    endpointSource.setData(bundle.endpoints)
  }

  if (map.getLayer(ROUTE_CASING_LAYER_ID)) {
    map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-color', palette.casing)
  }
  if (map.getLayer(ROUTE_ENDPOINT_CIRCLE_LAYER_ID)) {
    map.setPaintProperty(ROUTE_ENDPOINT_CIRCLE_LAYER_ID, 'circle-color', [
      'match',
      ['get', 'kind'],
      'start',
      palette.pinStartFill,
      palette.pinEndFill,
    ])
    map.setPaintProperty(
      ROUTE_ENDPOINT_CIRCLE_LAYER_ID,
      'circle-stroke-color',
      palette.pinStroke,
    )
  }
  if (map.getLayer(ROUTE_ENDPOINT_BADGE_LAYER_ID)) {
    map.setPaintProperty(ROUTE_ENDPOINT_BADGE_LAYER_ID, 'text-color', [
      'match',
      ['get', 'kind'],
      'end',
      theme === 'dark' ? '#141C27' : '#FFFFFF',
      palette.pinBadgeText,
    ])
  }
  if (map.getLayer(ROUTE_ENDPOINT_LABEL_LAYER_ID)) {
    map.setPaintProperty(ROUTE_ENDPOINT_LABEL_LAYER_ID, 'text-color', palette.labelText)
    map.setPaintProperty(ROUTE_ENDPOINT_LABEL_LAYER_ID, 'text-halo-color', palette.labelHalo)
  }

  syncExcludedPlaceLabels(map, plan || chosen?.start || chosen?.end ? labels : null)
}
