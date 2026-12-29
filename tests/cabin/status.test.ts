import { describe, expect, it } from 'vitest'
import {
  cabinHeading,
  describeSunDirection,
  formatCabinStatus,
  formatFerryDuration,
  formatFerryNote,
} from '@/cabin/status'
import { sunVector } from '@/core/sun'
import type { Sample } from '@/core/types'

function makeSample(overrides: Partial<Sample> = {}): Sample {
  return {
    lng: 123.19,
    lat: 13.62,
    heading: 0,
    // 2026-03-20 08:42 PH time (UTC+8) = 00:42 UTC
    timeMs: Date.UTC(2026, 2, 20, 0, 42, 0),
    durationS: 15,
    distanceM: 0,
    ferry: false,
    ...overrides,
  }
}

describe('cabinHeading', () => {
  it('returns plain headings for all four vehicles', () => {
    expect(cabinHeading('car')).toBe('Inside the car')
    expect(cabinHeading('van')).toBe('Inside the van')
    expect(cabinHeading('jeepney')).toBe('Inside the jeepney')
    expect(cabinHeading('bus')).toBe('Inside the bus')
  })
})

describe('describeSunDirection & formatCabinStatus', () => {
  it('names all eight relative sun directions plus overhead', () => {
    const cases: Array<[number, string]> = [
      [0, 'sun from the front'],
      [45, 'sun from the front right'],
      [90, 'sun from the right'],
      [135, 'sun from the back right'],
      [180, 'sun from the back'],
      [225, 'sun from the back left'],
      [270, 'sun from the left'],
      [315, 'sun from the front left'],
    ]
    for (const [az, expected] of cases) {
      expect(describeSunDirection(sunVector({ azimuth: az, elevation: 35 }, 0))).toBe(expected)
    }
    expect(describeSunDirection(sunVector({ azimuth: 90, elevation: 88 }, 0))).toBe('sun overhead')
  })

  it('formats daytime (with active seat sun/shade), night, and ferry statuses', () => {
    const sample = makeSample()
    const frontRight = sunVector({ azimuth: 45, elevation: 35 }, 0)
    expect(
      formatCabinStatus(sample, { azimuth: 45, elevation: 35 }, frontRight),
    ).toBe('8:42 AM: sun from the front right')

    const sample845 = makeSample({ timeMs: Date.UTC(2026, 2, 20, 0, 45, 0) })
    const leftSun = sunVector({ azimuth: 270, elevation: 35 }, 0)
    expect(
      formatCabinStatus(sample845, { azimuth: 270, elevation: 35 }, leftSun, 2 / 3),
    ).toBe('8:45 AM: sun from the left, on this seat now')
    expect(
      formatCabinStatus(sample845, { azimuth: 270, elevation: 35 }, leftSun, 0),
    ).toBe('8:45 AM: sun from the left, this seat is shaded')

    const nightDir = sunVector({ azimuth: 90, elevation: -10 }, 0)
    expect(
      formatCabinStatus(sample, { azimuth: 90, elevation: -10 }, nightDir, 0),
    ).toBe('No sun now')

    const ferrySample = makeSample({ ferry: true })
    expect(
      formatCabinStatus(ferrySample, { azimuth: 45, elevation: 35 }, frontRight, 1),
    ).toBe('On the ferry')
  })
})

describe('formatFerryNote', () => {
  it('returns null for road-only trips', () => {
    expect(formatFerryNote([makeSample(), makeSample()])).toBeNull()
  })

  it('computes total ferry time and leaves out road sample durations', () => {
    // 2 h 45 min = 165 min = 9900 s of ferry, plus 30 min of road
    const samples: Sample[] = [
      makeSample({ ferry: false, durationS: 900 }),
      makeSample({ ferry: true, durationS: 4950 }),
      makeSample({ ferry: true, durationS: 4950 }),
      makeSample({ ferry: false, durationS: 900 }),
    ]
    expect(formatFerryNote(samples)).toBe(
      'Includes a ferry, about 2 h 45 min. Seat times cover the road part only.',
    )
  })

  it('formats short and whole-hour ferry durations cleanly', () => {
    expect(formatFerryDuration(45 * 60)).toBe('45 min')
    expect(formatFerryDuration(120 * 60)).toBe('2 h')
    expect(formatFerryDuration(20)).toBe('1 min')
  })
})
