import { asset } from '@/lib/asset'
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  Map as MapLibreMap,
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl'
import { BICOL_MAP_BOUNDS, MAX_VECTOR_ZOOM } from './bundleProtocol'

export type MapTheme = 'light' | 'dark'

export interface BuildStyleOptions {
  /** Base origin for glyphs and terrain URLs, e.g. `window.location.origin`. */
  baseUrl?: string
  /** Set false when `/map/tiles.json` is unavailable to fall back to an empty background. */
  hasVectorTiles?: boolean
  /** Set false when `/map/terrain/...` tiles are unavailable. */
  hasTerrain?: boolean
}

export const MAP_ATTRIBUTION =
  '© OpenStreetMap contributors · Protomaps · Terrain: <a href="/#credits">Copernicus WorldDEM-30 © DLR e.V. and Airbus</a>, USGS, NOAA (Mapzen)'

export const PLACES_BARANGAY_LAYER_ID = 'places-barangay'
export const PLACES_TOWN_LAYER_ID = 'places-town'
export const POIS_LABEL_LAYER_ID = 'pois-label'

export const PLACES_BARANGAY_BASE_FILTER: ExpressionSpecification = [
  'any',
  ['in', ['get', 'kind'], ['literal', ['neighbourhood', 'macrohood']]],
  [
    'in',
    ['get', 'kind_detail'],
    ['literal', ['village', 'hamlet', 'suburb', 'quarter', 'neighbourhood']],
  ],
]

export const PLACES_TOWN_BASE_FILTER: ExpressionSpecification = [
  'all',
  ['==', ['get', 'kind'], 'locality'],
  [
    '!',
    [
      'in',
      ['get', 'kind_detail'],
      ['literal', ['village', 'hamlet', 'suburb', 'quarter', 'neighbourhood']],
    ],
  ],
]

interface BasemapPalette {
  background: string
  earth: string
  water: string
  waterLine: string
  forest: string
  grass: string
  farmland: string
  sand: string
  urban: string
  park: string
  boundary: string
  roadCasing: string
  highwayCasing: string
  highway: string
  majorRoad: string
  mediumRoad: string
  minorRoad: string
  path: string
  ferry: string
  building2d: string
  building2dOutline: string
  building3d: string
  hillshadeShadow: string
  hillshadeHighlight: string
  hillshadeAccent: string
  skyColor: string
  horizonColor: string
  fogColor: string
  labelPrimary: string
  labelSecondary: string
  labelSubtle: string
  labelHalo: string
}

const LIGHT_PALETTE: BasemapPalette = {
  background: '#5EC4D4',
  earth: '#CDE6B4',
  water: '#52BDD0',
  waterLine: '#3FAAC0',
  forest: '#85BF6E',
  grass: '#B1DA8E',
  farmland: '#D7E9AF',
  sand: '#F3E3B8',
  urban: '#F5ECD6',
  park: '#8EC977',
  boundary: '#7E967B',
  roadCasing: '#C8B899',
  highwayCasing: '#B78852',
  highway: '#F4C57A',
  majorRoad: '#F8DFAA',
  mediumRoad: '#FBF3DF',
  minorRoad: '#FFFDF7',
  path: '#D6C6A5',
  ferry: '#258196',
  building2d: '#E8DAC1',
  building2dOutline: '#D2BEA0',
  building3d: '#E2D0B4',
  hillshadeShadow: '#2B5136',
  hillshadeHighlight: '#FFFCE6',
  hillshadeAccent: '#4A7652',
  skyColor: '#5EB7EE',
  horizonColor: '#DDF3FA',
  fogColor: '#CBEBF4',
  labelPrimary: '#1A2724',
  labelSecondary: '#2F4640',
  labelSubtle: '#435B54',
  labelHalo: '#FFFDF8',
}

const DARK_PALETTE: BasemapPalette = {
  background: '#0A3544',
  earth: '#163529',
  water: '#093140',
  waterLine: '#135368',
  forest: '#0E271E',
  grass: '#1B3F31',
  farmland: '#1E412F',
  sand: '#353F33',
  urban: '#254036',
  park: '#123124',
  boundary: '#3C6A5B',
  roadCasing: '#0A1C16',
  highwayCasing: '#292117',
  highway: '#876B45',
  majorRoad: '#61533E',
  mediumRoad: '#384D43',
  minorRoad: '#283F36',
  path: '#2E473D',
  ferry: '#2A7B92',
  building2d: '#24453A',
  building2dOutline: '#31594C',
  building3d: '#2B5043',
  hillshadeShadow: '#04120D',
  hillshadeHighlight: '#4E8F6E',
  hillshadeAccent: '#183C2C',
  skyColor: '#0B1E32',
  horizonColor: '#1E5263',
  fogColor: '#153F4E',
  labelPrimary: '#F0F5EE',
  labelSecondary: '#C2D9CE',
  labelSubtle: '#95B5A7',
  labelHalo: '#0B1F19',
}

function withBase(baseUrl: string, path: string): string {
  if (!baseUrl) return path
  const trimmed = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl
  return `${trimmed}${path}`
}

/**
 * Normalizes endpoint place names into a list of lowercase candidate labels
 * to exclude from base-map place layers (e.g. "Tabaco City" -> ["tabaco city", "tabaco"]).
 */
export function buildExcludedPlaceNames(labels?: {
  start?: string
  end?: string
}): string[] {
  const result = new Set<string>()
  const rawValues = [labels?.start, labels?.end]

  for (const raw of rawValues) {
    if (!raw) continue
    const trimmed = raw.trim()
    if (!trimmed) continue

    const parts = [trimmed]
    const commaIdx = trimmed.indexOf(',')
    if (commaIdx > 0) {
      parts.push(trimmed.slice(0, commaIdx).trim())
    }

    for (const part of parts) {
      const lower = part.toLowerCase().replace(/\s+/g, ' ').trim()
      if (!lower) continue
      result.add(lower)
      if (lower.endsWith(' city')) {
        const bare = lower.slice(0, -5).trim()
        if (bare) result.add(bare)
      } else {
        result.add(`${lower} city`)
      }
    }
  }

  return Array.from(result)
}

/** Combines an optional base layer filter with an exclusion list on `name` and `name:en`. */
export function buildPlaceFilterWithExclusions(
  baseFilter: ExpressionSpecification | null,
  excludedNames: readonly string[],
): FilterSpecification | null {
  if (excludedNames.length === 0) {
    return baseFilter
  }

  const nameNotExcluded: ExpressionSpecification = [
    '!',
    ['in', ['downcase', ['coalesce', ['get', 'name'], '']], ['literal', excludedNames]],
  ]
  const nameEnNotExcluded: ExpressionSpecification = [
    '!',
    ['in', ['downcase', ['coalesce', ['get', 'name:en'], '']], ['literal', excludedNames]],
  ]

  if (baseFilter) {
    return ['all', baseFilter, nameNotExcluded, nameEnNotExcluded]
  }
  return ['all', nameNotExcluded, nameEnNotExcluded]
}

/**
 * Hides base-map place labels that match the active trip's start or end names
 * so endpoint pins do not create duplicate town labels.
 */
export function syncExcludedPlaceLabels(
  map: MapLibreMap,
  labels?: { start?: string; end?: string } | null,
): void {
  const excluded = labels ? buildExcludedPlaceNames(labels) : []

  if (map.getLayer(PLACES_TOWN_LAYER_ID)) {
    map.setFilter(
      PLACES_TOWN_LAYER_ID,
      buildPlaceFilterWithExclusions(PLACES_TOWN_BASE_FILTER, excluded),
    )
  }
  if (map.getLayer(PLACES_BARANGAY_LAYER_ID)) {
    map.setFilter(
      PLACES_BARANGAY_LAYER_ID,
      buildPlaceFilterWithExclusions(PLACES_BARANGAY_BASE_FILTER, excluded),
    )
  }
  if (map.getLayer(POIS_LABEL_LAYER_ID)) {
    map.setFilter(
      POIS_LABEL_LAYER_ID,
      buildPlaceFilterWithExclusions(null, excluded),
    )
  }
}

/**
 * Builds a self-hosted MapLibre style for Bicol using Protomaps v4 vector tiles,
 * Terrarium terrain tiles, tropical light/dark palettes, sky horizon, and local Noto Sans glyphs.
 */
export function buildStyle(
  theme: MapTheme,
  options: BuildStyleOptions = {},
): StyleSpecification {
  const palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE
  const baseUrl = options.baseUrl ?? ''
  const hasVectorTiles = options.hasVectorTiles ?? true
  const hasTerrain = options.hasTerrain ?? true

  const sources: Record<string, SourceSpecification> = {}
  const layers: LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': hasVectorTiles ? palette.background : palette.earth,
      },
    },
  ]

  const boundsTuple: [number, number, number, number] = [
    BICOL_MAP_BOUNDS[0][0],
    BICOL_MAP_BOUNDS[0][1],
    BICOL_MAP_BOUNDS[1][0],
    BICOL_MAP_BOUNDS[1][1],
  ]

  if (hasVectorTiles) {
    sources.protomaps = {
      type: 'vector',
      tiles: ['bicol://{z}/{x}/{y}'],
      minzoom: 0,
      maxzoom: MAX_VECTOR_ZOOM,
      bounds: boundsTuple,
    }
    // The tiles carry land cover only up to zoom 7, so stretch those tiles over every zoom.
    sources.landcover = {
      type: 'vector',
      tiles: ['bicol://{z}/{x}/{y}'],
      minzoom: 0,
      maxzoom: 7,
      bounds: boundsTuple,
    }
  }

  if (hasTerrain) {
    const terrainTileUrl = withBase(baseUrl, asset('/map/terrain/{z}/{x}/{y}.png'))
    sources.terrain = {
      type: 'raster-dem',
      tiles: [terrainTileUrl],
      encoding: 'terrarium',
      tileSize: 256,
      minzoom: 5,
      maxzoom: 10,
      bounds: boundsTuple,
    }
    sources.hillshade = {
      type: 'raster-dem',
      tiles: [terrainTileUrl],
      encoding: 'terrarium',
      tileSize: 256,
      minzoom: 5,
      maxzoom: 10,
      bounds: boundsTuple,
    }
  }

  if (hasVectorTiles) {
    layers.push(
      {
        id: 'earth',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'earth',
        paint: {
          'fill-color': palette.earth,
        },
      },
      {
        id: 'landcover',
        type: 'fill',
        source: 'landcover',
        'source-layer': 'landcover',
        paint: {
          'fill-color': [
            'match',
            ['get', 'kind'],
            ['forest', 'wood'],
            palette.forest,
            ['grassland', 'grass', 'scrub'],
            palette.grass,
            ['farmland', 'crop'],
            palette.farmland,
            ['barren', 'sand'],
            palette.sand,
            palette.earth,
          ],
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 11, 0.7, 14, 0.35],
        },
      },
      {
        id: 'landuse',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'landuse',
        paint: {
          'fill-color': [
            'match',
            ['get', 'kind'],
            ['park', 'national_park', 'nature_reserve', 'protected_area', 'garden', 'golf_course'],
            palette.park,
            ['wood', 'forest'],
            palette.forest,
            ['farmland', 'orchard'],
            palette.farmland,
            ['beach'],
            palette.sand,
            ['urban_area', 'residential', 'commercial', 'industrial'],
            palette.urban,
            'rgba(0, 0, 0, 0)',
          ],
          'fill-opacity': 0.7,
        },
      },
    )
  }

  if (hasTerrain) {
    layers.push({
      id: 'terrain-hillshade',
      type: 'hillshade',
      source: 'hillshade',
      paint: {
        'hillshade-shadow-color': palette.hillshadeShadow,
        'hillshade-highlight-color': palette.hillshadeHighlight,
        'hillshade-accent-color': palette.hillshadeAccent,
        'hillshade-exaggeration': theme === 'dark' ? 0.68 : 0.62,
        'hillshade-illumination-direction': 315,
      },
    })
  }

  if (hasVectorTiles) {
    layers.push(
      {
        id: 'water',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'water',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': palette.water,
        },
      },
      {
        id: 'water-lines',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'water',
        filter: ['==', ['geometry-type'], 'LineString'],
        minzoom: 9,
        paint: {
          'line-color': palette.waterLine,
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 14, 2.4],
        },
      },
      {
        id: 'boundaries',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'boundaries',
        paint: {
          'line-color': palette.boundary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.9, 12, 1.5],
          'line-dasharray': [4, 3],
          'line-opacity': 0.72,
        },
      },
      {
        id: 'roads-ferry',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        filter: ['==', ['get', 'kind'], 'ferry'],
        paint: {
          'line-color': palette.ferry,
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 13, 2],
          'line-dasharray': [3, 3],
          'line-opacity': 0.8,
        },
      },
      {
        id: 'roads-path',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 14,
        filter: ['==', ['get', 'kind'], 'path'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.path,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.9, 16, 1.6],
          'line-dasharray': [2, 2],
        },
      },
      {
        id: 'roads-minor-casing',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 12,
        filter: ['==', ['get', 'kind'], 'minor_road'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 1.4, 16, 6.2],
        },
      },
      {
        id: 'roads-minor',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 12,
        filter: ['==', ['get', 'kind'], 'minor_road'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.minorRoad,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.8, 16, 4.6],
        },
      },
      {
        id: 'roads-medium-casing',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 10,
        filter: ['==', ['get', 'kind'], 'medium_road'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, 1.8, 16, 9],
        },
      },
      {
        id: 'roads-medium',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 10,
        filter: ['==', ['get', 'kind'], 'medium_road'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.mediumRoad,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, 1.1, 16, 7],
        },
      },
      {
        id: 'roads-major-casing',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 7,
        filter: ['==', ['get', 'kind'], 'major_road'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 7, 1.8, 16, 11.5],
        },
      },
      {
        id: 'roads-major',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 7,
        filter: ['==', ['get', 'kind'], 'major_road'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.majorRoad,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 7, 1.1, 16, 9],
        },
      },
      {
        id: 'roads-highway-casing',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 6,
        filter: ['==', ['get', 'kind'], 'highway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.highwayCasing,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 2.4, 16, 14],
        },
      },
      {
        id: 'roads-highway',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        minzoom: 6,
        filter: ['==', ['get', 'kind'], 'highway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.highway,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 1.5, 16, 11],
        },
      },
      {
        id: 'buildings-2d',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'buildings',
        minzoom: 13,
        maxzoom: 14,
        paint: {
          'fill-color': palette.building2d,
          'fill-outline-color': palette.building2dOutline,
          'fill-opacity': 0.78,
        },
      },
      {
        id: 'buildings-3d',
        type: 'fill-extrusion',
        source: 'protomaps',
        'source-layer': 'buildings',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': palette.building3d,
          'fill-extrusion-height': ['coalesce', ['to-number', ['get', 'height']], 4],
          'fill-extrusion-base': ['coalesce', ['to-number', ['get', 'min_height']], 0],
          'fill-extrusion-opacity': 0.76,
        },
      },
      {
        id: PLACES_BARANGAY_LAYER_ID,
        type: 'symbol',
        source: 'protomaps',
        'source-layer': 'places',
        minzoom: 11,
        filter: PLACES_BARANGAY_BASE_FILTER,
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10.5, 15, 12.5],
          'text-max-width': 8,
          'text-padding': 4,
        },
        paint: {
          'text-color': palette.labelSubtle,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.8,
        },
      },
      {
        id: PLACES_TOWN_LAYER_ID,
        type: 'symbol',
        source: 'protomaps',
        'source-layer': 'places',
        minzoom: 7,
        filter: PLACES_TOWN_BASE_FILTER,
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Medium'],
          'text-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            7,
            ['case', ['==', ['get', 'kind_detail'], 'city'], 13, 11.5],
            13,
            ['case', ['==', ['get', 'kind_detail'], 'city'], 16, 13.5],
          ],
          'text-max-width': 9,
          'text-padding': 6,
        },
        paint: {
          'text-color': palette.labelPrimary,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 2.2,
        },
      },
      {
        id: 'places-region',
        type: 'symbol',
        source: 'protomaps',
        'source-layer': 'places',
        minzoom: 6,
        maxzoom: 11,
        filter: ['==', ['get', 'kind'], 'region'],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11, 10, 13],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.12,
        },
        paint: {
          'text-color': palette.labelSecondary,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 2,
          'text-opacity': 0.88,
        },
      },
      {
        id: POIS_LABEL_LAYER_ID,
        type: 'symbol',
        source: 'protomaps',
        'source-layer': 'pois',
        minzoom: 14,
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 10.5,
          'text-max-width': 8,
          'text-padding': 6,
        },
        paint: {
          'text-color': palette.labelSubtle,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.5,
          'text-opacity': 0.88,
        },
      },
    )
  }

  const style: StyleSpecification = {
    version: 8,
    name: `bicol-${theme}`,
    glyphs: withBase(baseUrl, asset('/fonts/{fontstack}/{range}.pbf')),
    sky: {
      'sky-color': palette.skyColor,
      'horizon-color': palette.horizonColor,
      'fog-color': palette.fogColor,
      'sky-horizon-blend': 0.65,
      'horizon-fog-blend': 0.75,
      'fog-ground-blend': 0.55,
    },
    sources,
    layers,
  }

  if (hasTerrain) {
    style.terrain = {
      source: 'terrain',
      exaggeration: 1,
    }
  }

  return style
}
