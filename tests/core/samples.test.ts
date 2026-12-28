import { describe, expect, it } from 'vitest'
import { buildSamples } from '../../src/core/samples'
import type { Route } from '../../src/core/types'

const M = 1 / 111195 // degrees of latitude per metre
const route: Route = {
  coords: [[123, 13], [123, 13 + 1000 * M], [123 + (500 * M) / Math.cos((13 * Math.PI) / 180), 13 + 1000 * M]],
  durations: [100, 40], ferry: [false, false], distanceM: 1500, durationS: 140,
}
const T0 = Date.parse('2026-06-21T00:00:00Z')
const total = (s: { durationS: number }[]) => s.reduce((a, b) => a + b.durationS, 0)

describe('buildSamples', () => {
  it('has samples of at most 15 s that add up to the trip', () => {
    const s = buildSamples(route, T0, 1)
    expect(Math.max(...s.map((x) => x.durationS))).toBeLessThanOrEqual(15 + 1e-9)
    expect(total(s)).toBeCloseTo(140, 6)
  })
  it('keeps the 15 s limit when traffic stretches the trip', () => {
    const s = buildSamples(route, T0, 2.5)
    expect(Math.max(...s.map((x) => x.durationS))).toBeLessThanOrEqual(15 + 1e-9)
    expect(total(s)).toBeCloseTo(350, 6)
  })
  it('never mixes two headings: north then east', () => {
    for (const x of buildSamples(route, T0, 1)) {
      const north = Math.min(x.heading, 360 - x.heading) < 0.5
      expect(north || Math.abs(x.heading - 90) < 0.5).toBe(true)
    }
  })
  it('uses the middle of each sample for time, place and distance', () => {
    const s = buildSamples(route, T0, 1)
    let t = 0
    for (const x of s) {
      expect(x.timeMs).toBeCloseTo(T0 + (t + x.durationS / 2) * 1000, 0)
      t += x.durationS
    }
    expect(s[0].lat).toBeCloseTo(13 + (s[0].durationS / 2) * 10 * M, 6)
    expect(s[0].distanceM).toBeCloseTo((s[0].durationS / 2) * 10, 0)
    expect(s.every((x, i) => i === 0 || x.distanceM > s[i - 1].distanceM)).toBe(true)
  })
  it('ignores repeated points and zero-length segments without NaN', () => {
    const s = buildSamples({ coords: [[123, 13], [123, 13], [123, 13.01]], durations: [0, 60], ferry: [false, false], distanceM: 1112, durationS: 60 }, T0, 1)
    expect(total(s)).toBeCloseTo(60, 6)
    expect(s.every((x) => Number.isFinite(x.heading) && Number.isFinite(x.lat))).toBe(true)
  })
  it('keeps waiting time on a zero-length segment, using a neighbour heading', () => {
    const s = buildSamples({ coords: [[123, 13], [123, 13], [123.01, 13]], durations: [30, 60], ferry: [false, false], distanceM: 1083, durationS: 90 }, T0, 1)
    expect(total(s)).toBeCloseTo(90, 6)
    s.forEach((x) => expect(x.heading).toBeCloseTo(90, 0))
  })
  it('does not stretch ferry time with traffic, and marks ferry samples', () => {
    const s = buildSamples({ ...route, ferry: [false, true] }, T0, 2)
    expect(total(s.filter((x) => x.ferry))).toBeCloseTo(40, 6)
    expect(total(s.filter((x) => !x.ferry))).toBeCloseTo(200, 6)
  })
  it('returns nothing for a route with fewer than two points', () => {
    expect(buildSamples({ coords: [[123, 13]], durations: [], ferry: [], distanceM: 0, durationS: 0 }, T0, 1)).toEqual([])
  })
})
