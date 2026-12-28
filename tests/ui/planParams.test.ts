import { describe, expect, it } from 'vitest'
import {
  formatTripSummaryMeta,
  parsePlanParams,
} from '../../src/components/planParams'
import type { Place } from '../../src/core/api'
import { phDateTimeToUtcMs } from '../../src/hooks/phTime'

const PLACES: Place[] = [
  {
    name: 'Legazpi City',
    kind: 'City',
    area: 'Albay',
    coord: [123.74073, 13.14125],
  },
  {
    name: 'Naga City',
    kind: 'City',
    area: 'Camarines Sur',
    coord: [123.18139, 13.61917],
  },
  {
    name: 'Naga City Hall',
    kind: 'Town Hall',
    area: 'Naga City, Camarines Sur',
    coord: [123.19, 13.62],
  },
  {
    name: 'Daet',
    kind: 'Municipality',
    area: 'Camarines Norte',
    coord: [122.9553, 14.1122],
  },
]

describe('parsePlanParams', () => {
  it('matches exact town names and vehicle from the query string', () => {
    const parsed = parsePlanParams(
      '?from=Naga%20City&to=Legazpi%20City&vehicle=bus',
      PLACES,
    )
    expect(parsed.from?.name).toBe('Naga City')
    expect(parsed.to?.name).toBe('Legazpi City')
    expect(parsed.vehicleId).toBe('bus')
  })

  it('ignores unknown place names and invalid vehicle values', () => {
    const parsed = parsePlanParams(
      '?from=Atlantis&to=Daet&vehicle=helicopter',
      PLACES,
    )
    expect(parsed.from).toBeNull()
    expect(parsed.to?.name).toBe('Daet')
    expect(parsed.vehicleId).toBeNull()
  })

  it('matches case-insensitively and handles city names without trailing City', () => {
    const parsed = parsePlanParams('?from=naga&to=legazpi&vehicle=van', PLACES)
    expect(parsed.from?.name).toBe('Naga City')
    expect(parsed.to?.name).toBe('Legazpi City')
    expect(parsed.vehicleId).toBe('van')
  })
})

describe('formatTripSummaryMeta', () => {
  it('formats date, time, vehicle, and traffic in Philippine time', () => {
    // Tue 29 Dec 2026, 07:30 PHT
    const departMs = phDateTimeToUtcMs('2026-12-29', '07:30')!
    expect(formatTripSummaryMeta(departMs, 'bus', 1)).toBe(
      'Tue 29 Dec, 7:30 AM · Bus · light traffic',
    )
    expect(formatTripSummaryMeta(departMs, 'jeepney', 1.4)).toBe(
      'Tue 29 Dec, 7:30 AM · Jeepney · moderate traffic',
    )
    expect(formatTripSummaryMeta(departMs, 'car', 2)).toBe(
      'Tue 29 Dec, 7:30 AM · Car · heavy traffic',
    )
  })
})
