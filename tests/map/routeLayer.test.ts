import { describe, expect, it } from 'vitest'
import type { TripPlan } from '@/core/api'
import type { Sample } from '@/core/types'
import {
  buildRouteGeoJSON,
  exposureToStep,
  getExposureStatus,
  mergeRouteSegments,
  type RoutePalette,
} from '@/map/routeLayer'

const PALETTE: RoutePalette = {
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

function makeSample(i: number, ferry = false, heading = 0): Sample {
  return {
    lng: 123.1 + i * 0.01,
    lat: 13.6 + i * 0.005,
    heading,
    timeMs: 1_700_000_000_000 + i * 15_000,
    durationS: 15,
    distanceM: i * 200,
    ferry,
  }
}

describe('exposureToStep', () => {
  it('maps 0..1 exposure using the same 5-step cut points as the seat map', () => {
    expect(exposureToStep(-0.1)).toBe(1)
    expect(exposureToStep(0)).toBe(1)
    expect(exposureToStep(0.05)).toBe(1)
    expect(exposureToStep(0.06)).toBe(2)
    expect(exposureToStep(0.25)).toBe(2)
    expect(exposureToStep(1 / 3)).toBe(3)
    expect(exposureToStep(0.5)).toBe(3)
    expect(exposureToStep(2 / 3)).toBe(4)
    expect(exposureToStep(0.75)).toBe(4)
    expect(exposureToStep(0.76)).toBe(5)
    expect(exposureToStep(1)).toBe(5)
    expect(exposureToStep(1.5)).toBe(5)
    expect(exposureToStep(Number.NaN)).toBe(1)
  })
})

describe('getExposureStatus', () => {
  it('returns Shade, Partly in sun, In sun, and Ferry aligned to the 5-step colours', () => {
    expect(getExposureStatus(false, 0)).toEqual({
      label: 'Shade',
      step: 1,
      colorVar: 'var(--exposure-1)',
    })
    expect(getExposureStatus(false, 0.04)).toEqual({
      label: 'Shade',
      step: 1,
      colorVar: 'var(--exposure-1)',
    })
    expect(getExposureStatus(false, 0.2)).toEqual({
      label: 'Partly in sun',
      step: 2,
      colorVar: 'var(--exposure-2)',
    })
    expect(getExposureStatus(false, 1 / 3)).toEqual({
      label: 'Partly in sun',
      step: 3,
      colorVar: 'var(--exposure-3)',
    })
    expect(getExposureStatus(false, 2 / 3)).toEqual({
      label: 'In sun',
      step: 4,
      colorVar: 'var(--exposure-4)',
    })
    expect(getExposureStatus(false, 1)).toEqual({
      label: 'In sun',
      step: 5,
      colorVar: 'var(--exposure-5)',
    })
    expect(getExposureStatus(true, 1)).toEqual({
      label: 'Ferry',
      step: null,
      colorVar: 'var(--muted-foreground)',
    })
  })
})

describe('mergeRouteSegments', () => {
  it('merges consecutive samples in the same exposure step into a single segment', () => {
    const samples = [0, 1, 2, 3, 4].map((i) => makeSample(i))
    // All fall inside step 3 (0.25 < x <= 0.5)
    const exposures = [0.3, 1 / 3, 0.4, 0.45, 0.5]

    const segments = mergeRouteSegments(samples, exposures, PALETTE, {
      start: [123.095, 13.5975],
      end: [123.145, 13.6225],
    })

    expect(segments).toHaveLength(1)
    expect(segments[0].step).toBe(3)
    expect(segments[0].color).toBe(PALETTE.steps[3])
    expect(segments[0].ferry).toBe(false)
    expect(segments[0].startIndex).toBe(0)
    expect(segments[0].endIndex).toBe(4)
    expect(segments[0].coords[0]).toEqual([123.095, 13.5975])
    expect(segments[0].coords[segments[0].coords.length - 1]).toEqual([123.145, 13.6225])
  })

  it('splits on step changes while sharing exact boundary midpoints with no gaps', () => {
    const samples = [0, 1, 2, 3, 4, 5].map((i) => makeSample(i))
    const exposures = [0, 0.03, 1 / 3, 0.48, 0.9, 1]

    const segments = mergeRouteSegments(samples, exposures, PALETTE)

    expect(segments).toHaveLength(3)
    expect(segments.map((s) => [s.startIndex, s.endIndex, s.step])).toEqual([
      [0, 1, 1],
      [2, 3, 3],
      [4, 5, 5],
    ])
    expect(segments[0].color).toBe(PALETTE.steps[1])
    expect(segments[1].color).toBe(PALETTE.steps[3])
    expect(segments[2].color).toBe(PALETTE.steps[5])

    // Adjacent segments share the exact transition vertex
    expect(segments[0].coords[segments[0].coords.length - 1]).toEqual(segments[1].coords[0])
    expect(segments[1].coords[segments[1].coords.length - 1]).toEqual(segments[2].coords[0])
  })

  it('keeps ferry segments separate and grey even when adjacent road samples are also step 1', () => {
    const samples = [
      makeSample(0, false),
      makeSample(1, false),
      makeSample(2, true),
      makeSample(3, true),
      makeSample(4, false),
    ]
    const exposures = [0, 0, 0, 0, 0]

    const segments = mergeRouteSegments(samples, exposures, PALETTE)

    expect(segments).toHaveLength(3)
    expect(segments[0].ferry).toBe(false)
    expect(segments[0].color).toBe(PALETTE.steps[1])
    expect(segments[1].ferry).toBe(true)
    expect(segments[1].step).toBeNull()
    expect(segments[1].color).toBe(PALETTE.ferry)
    expect(segments[2].ferry).toBe(false)
    expect(segments[2].color).toBe(PALETTE.steps[1])
  })

  it('handles empty and single-sample routes gracefully', () => {
    expect(mergeRouteSegments([], [], PALETTE)).toEqual([])

    const single = mergeRouteSegments([makeSample(0)], [1], PALETTE)
    expect(single).toHaveLength(1)
    expect(single[0].coords.length).toBeGreaterThanOrEqual(2)
    expect(single[0].color).toBe(PALETTE.steps[5])
  })
})

describe('buildRouteGeoJSON', () => {
  it('shows a pin for each chosen place before a route exists', () => {
    const pins = (chosen?: { start?: [number, number]; end?: [number, number] }) =>
      buildRouteGeoJSON(null, null, PALETTE, { start: 'Naga City', end: 'Caramoan' }, chosen).endpoints.features.map(
        (f) => [f.properties.badge, f.properties.label, f.geometry.coordinates],
      )
    expect(pins()).toEqual([])
    expect(pins({ start: [123.18, 13.62] })).toEqual([['A', 'Naga City', [123.18, 13.62]]])
    expect(pins({ end: [123.86, 13.77] })).toEqual([['B', 'Caramoan', [123.86, 13.77]]])
    expect(pins({ start: [123.18, 13.62], end: [123.86, 13.77] })).toHaveLength(2)
  })

  it('builds merged 5-step route features plus A and B pins with non-overlapping label placement', () => {
    // Heading north (0 deg): start label offsets south (positive y, anchor top) away from vehicle
    const samples = [makeSample(0, false, 0), makeSample(1, false, 0), makeSample(2, false, 0)]
    const plan: TripPlan = {
      route: {
        coords: [
          [123.09, 13.59],
          [123.13, 13.62],
        ],
        durations: [45],
        ferry: [false],
        distanceM: 600,
        durationS: 45,
      },
      samples,
      result: {
        roadMinutes: 0.75,
        bestSeatId: '2A',
        seatMatters: true,
        seats: [
          { seatId: '2A', sunMinutes: 0.25, weightedMinutes: 0.25, exposure: [0, 0, 1] },
          { seatId: '2C', sunMinutes: 0.75, weightedMinutes: 0.75, exposure: [1, 1, 1] },
        ],
      },
    }

    const geo = buildRouteGeoJSON(plan, '2A', PALETTE, {
      start: 'Daraga',
      end: 'Tabaco City',
    })

    expect(geo.line.features).toHaveLength(2)
    expect(geo.endpoints.features).toHaveLength(2)
    expect(geo.endpoints.features[0].properties).toMatchObject({
      kind: 'start',
      badge: 'A',
      label: 'Daraga',
      labelAnchor: 'top',
    })
    expect(geo.endpoints.features[0].properties.labelOffset[1]).toBeGreaterThan(2)
    expect(geo.endpoints.features[1].properties).toMatchObject({
      kind: 'end',
      badge: 'B',
      label: 'Tabaco City',
      labelAnchor: 'bottom',
    })
  })
})
