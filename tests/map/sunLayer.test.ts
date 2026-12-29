import { describe, expect, it } from 'vitest'
import {
  buildExcludedPlaceNames,
  buildPlaceFilterWithExclusions,
  buildStyle,
  PLACES_TOWN_BASE_FILTER,
} from '@/map/style'
import { computeDomeRadius, computeVehicleScale, sunOffset } from '@/map/sunLayer'

describe('sunOffset', () => {
  it('places azimuth 90 due east on the horizon', () => {
    const [east, north, up] = sunOffset({ azimuth: 90, elevation: 0 }, 100)
    expect(east).toBeCloseTo(100, 6)
    expect(north).toBeCloseTo(0, 6)
    expect(up).toBeCloseTo(0, 6)
  })

  it('places azimuth 0 due north on the horizon', () => {
    const [east, north, up] = sunOffset({ azimuth: 0, elevation: 0 }, 100)
    expect(east).toBeCloseTo(0, 6)
    expect(north).toBeCloseTo(100, 6)
    expect(up).toBeCloseTo(0, 6)
  })

  it('places azimuth 180 due south on the horizon', () => {
    const [east, north, up] = sunOffset({ azimuth: 180, elevation: 0 }, 100)
    expect(east).toBeCloseTo(0, 6)
    expect(north).toBeCloseTo(-100, 6)
    expect(up).toBeCloseTo(0, 6)
  })

  it('places azimuth 270 due west on the horizon', () => {
    const [east, north, up] = sunOffset({ azimuth: 270, elevation: 0 }, 50)
    expect(east).toBeCloseTo(-50, 6)
    expect(north).toBeCloseTo(0, 6)
    expect(up).toBeCloseTo(0, 6)
  })

  it('places elevation 90 directly overhead at the zenith', () => {
    const [east, north, up] = sunOffset({ azimuth: 135, elevation: 90 }, 80)
    expect(east).toBeCloseTo(0, 6)
    expect(north).toBeCloseTo(0, 6)
    expect(up).toBeCloseTo(80, 6)
  })

  it('computes intermediate elevation and negative night elevation on the sphere', () => {
    const [east, north, up] = sunOffset({ azimuth: 90, elevation: 30 }, 100)
    expect(east).toBeCloseTo(100 * Math.cos(Math.PI / 6), 6)
    expect(north).toBeCloseTo(0, 6)
    expect(up).toBeCloseTo(50, 6)
    expect(Math.hypot(east, north, up)).toBeCloseTo(100, 6)

    const [nEast, nNorth, nUp] = sunOffset({ azimuth: 270, elevation: -20 }, 100)
    expect(nEast).toBeLessThan(0)
    expect(nNorth).toBeCloseTo(0, 6)
    expect(nUp).toBeLessThan(0)
    expect(Math.hypot(nEast, nNorth, nUp)).toBeCloseTo(100, 6)
  })
})

describe('zoom scaling helpers', () => {
  it('keeps vehicle at least 1x real size and defaults to ~64 px when zoomed out', () => {
    expect(computeVehicleScale(11.4, 0.1)).toBe(1)
    expect(computeVehicleScale(4, 20)).toBeCloseTo(320, 6)
    expect(computeVehicleScale(5, 20, 40)).toBeCloseTo(160, 6)
  })

  it('scales dome radius proportionally with metersPerPixel', () => {
    expect(computeDomeRadius(10, 160)).toBeCloseTo(1600, 6)
    expect(computeDomeRadius(0.1, 160)).toBeGreaterThanOrEqual(35)
  })
})

describe('buildStyle & place deduplication', () => {
  it('uses self-hosted sources, Noto Sans fonts, terrain exaggeration 1, sky horizon, and z14 3D buildings', () => {
    for (const theme of ['light', 'dark'] as const) {
      const style = buildStyle(theme)
      expect(style.glyphs).toBe('/fonts/{fontstack}/{range}.pbf')
      expect(style.terrain).toEqual({ source: 'terrain', exaggeration: 1 })
      expect(style.sky).toBeDefined()
      expect(style.sky?.['horizon-color']).toBeTruthy()

      const protomaps = style.sources.protomaps
      expect(protomaps?.type).toBe('vector')
      if (protomaps?.type === 'vector') {
        expect(protomaps.tiles).toEqual(['bicol://{z}/{x}/{y}'])
        expect(protomaps.maxzoom).toBe(15)
      }

      const hillshade = style.layers.find((l) => l.id === 'terrain-hillshade')
      expect(hillshade?.type).toBe('hillshade')

      const buildings3d = style.layers.find((l) => l.id === 'buildings-3d')
      expect(buildings3d?.type).toBe('fill-extrusion')
      expect(buildings3d?.minzoom).toBe(14)

      for (const layer of style.layers) {
        if (layer.type === 'symbol' && layer.layout && 'text-font' in layer.layout) {
          const fonts = layer.layout['text-font'] as string[]
          for (const f of fonts) {
            expect(['Noto Sans Regular', 'Noto Sans Medium']).toContain(f)
          }
        }
      }
    }
  })

  it('falls back cleanly to an empty background style when map data is missing', () => {
    const fallback = buildStyle('light', { hasVectorTiles: false, hasTerrain: false })
    expect(Object.keys(fallback.sources)).toHaveLength(0)
    expect(fallback.terrain).toBeUndefined()
    expect(fallback.layers).toHaveLength(1)
    expect(fallback.layers[0].type).toBe('background')
  })

  it('builds candidate place names with and without City suffix to prevent duplicate labels', () => {
    const names = buildExcludedPlaceNames({ start: 'Daraga', end: 'Tabaco City' })
    expect(names).toContain('daraga')
    expect(names).toContain('daraga city')
    expect(names).toContain('tabaco city')
    expect(names).toContain('tabaco')

    expect(buildPlaceFilterWithExclusions(PLACES_TOWN_BASE_FILTER, [])).toBe(
      PLACES_TOWN_BASE_FILTER,
    )
    const filtered = buildPlaceFilterWithExclusions(PLACES_TOWN_BASE_FILTER, names)
    expect(Array.isArray(filtered)).toBe(true)
  })
})
