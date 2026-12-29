import { describe, expect, it } from 'vitest'
import { busLinesNote, formatTripDuration, sunTimesNote } from '@/components/tripFacts'
import { buildSamples } from '@/core/samples'
import type { Route } from '@/core/types'
import { ROAD_TIME_FACTOR, VEHICLES } from '@/core/vehicles'

const route: Route = {
  coords: [[123.18, 13.62], [123.5, 13.7], [123.86, 13.77]],
  durations: [162 * 60, 1800],
  ferry: [false, true],
  distanceM: 135_000,
  durationS: 162 * 60 + 1800,
}

describe('trip facts', () => {
  it('makes a bus take about 4 hours where a car takes 2 h 42 min, and leaves ferries alone', () => {
    const road = { ...route, ferry: [false, false], durations: [162 * 60, 0] }
    expect(formatTripDuration(buildSamples(road, 0, ROAD_TIME_FACTOR.bus))).toBe('About 4 h 5 min, estimated')
    const ferryS = buildSamples(route, 0, ROAD_TIME_FACTOR.bus).filter((s) => s.ferry).reduce((a, s) => a + s.durationS, 0)
    expect(ferryS).toBeCloseTo(1800)
  })
  it('gives sunrise and sunset for the starting place and day', () => {
    const depart = Date.parse('2026-12-29T04:30:00+08:00')
    expect(sunTimesNote(buildSamples(route, depart, 1))).toBe('Sunrise 6:09 AM · Sunset 5:29 PM')
    expect(sunTimesNote([])).toBeNull()
  })
  it('names local bus lines in both directions, for buses only', () => {
    expect(busLinesNote('bus', 'Naga City', 'Caramoan')).toBe('Buses on this route: Florencia and MRR')
    expect(busLinesNote('bus', 'Lagonoy', 'Naga City')).toBe('Buses on this route: JC Liner and A Team')
    expect(busLinesNote('van', 'Naga City', 'Caramoan')).toBeNull()
    expect(busLinesNote('bus', 'Naga City', 'Daet')).toBeNull()
  })
  it('seats the bus three left and two right of the aisle, with six across the back', () => {
    const row = (n: number) => VEHICLES.bus.seats.filter((s) => s.id.startsWith(String(n)) && s.id.length === String(n).length + 1)
    expect(row(5).filter((s) => s.x < 0)).toHaveLength(3)
    expect(row(5).filter((s) => s.x > 0)).toHaveLength(2)
    expect(row(11)).toHaveLength(6)
  })
  it('gives the bus one window per row on each side, and a door only on the right', () => {
    const side = (face: string) => VEHICLES.bus.openings.filter((o) => o.face === face)
    expect(side('left')).toHaveLength(12)
    expect(side('right')).toHaveLength(12)
    expect(side('right').filter((o) => o.bottom < 0.3)).toHaveLength(1)
    expect(side('left').filter((o) => o.bottom < 0.3)).toHaveLength(0)
  })
})
