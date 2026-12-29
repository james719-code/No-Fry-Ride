import { describe, expect, it } from 'vitest'
import { sunPosition, sunriseSunset, sunVector } from '../../src/core/sun'
import usno from '../fixtures/usno-sun.json'

const angle = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

describe('sunPosition against the US Naval Observatory', () => {
  it.each(usno.filter((r) => r.elevation > 5))('$place $time', (r) => {
    const s = sunPosition(Date.parse(r.time), r.lng, r.lat)
    expect(Math.abs(s.elevation - r.elevation)).toBeLessThan(0.5)
    // Azimuth is measured on the sky, since it swings wildly when the sun is overhead.
    expect(angle(s.azimuth, r.azimuth) * Math.cos((r.elevation * Math.PI) / 180)).toBeLessThan(0.5)
    expect(s.azimuth).toBeGreaterThanOrEqual(0)
    expect(s.azimuth).toBeLessThan(360)
  })
  it('is negative at midnight', () => {
    expect(sunPosition(Date.parse('2026-06-21T16:00:00Z'), 123.19, 13.62).elevation).toBeLessThan(-20)
  })
})

describe('sunriseSunset', () => {
  const at = (time: string) => sunriseSunset(Date.parse(time), 123.19, 13.62)!
  it('finds when the sun crosses the horizon', () => {
    for (const day of ['2026-03-21', '2026-06-21', '2026-12-29']) {
      const { riseMs, setMs } = at(`${day}T12:00:00+08:00`)
      for (const ms of [riseMs, setMs]) expect(Math.abs(sunPosition(ms, 123.19, 13.62).elevation)).toBeLessThan(0.6)
      expect(sunPosition(riseMs + 600_000, 123.19, 13.62).elevation).toBeGreaterThan(1)
      expect(sunPosition(setMs + 600_000, 123.19, 13.62).elevation).toBeLessThan(-1)
    }
  })
  it('uses the Philippine day, whatever the hour of departure', () => {
    const noon = at('2026-12-29T12:00:00+08:00')
    for (const time of ['00:15', '05:00', '23:45']) {
      expect(Math.abs(at(`2026-12-29T${time}:00+08:00`).riseMs - noon.riseMs)).toBeLessThan(60_000)
    }
  })
})

describe('sunVector (vehicle frame: right, forward, up)', () => {
  const near = (v: number[], e: number[]) => v.forEach((x, i) => expect(x).toBeCloseTo(e[i], 6))
  it('puts an eastern sun on the right when heading north', () => near(sunVector({ azimuth: 90, elevation: 0 }, 0), [1, 0, 0]))
  it('puts an eastern sun on the left when heading south', () => near(sunVector({ azimuth: 90, elevation: 0 }, 180), [-1, 0, 0]))
  it('puts an eastern sun ahead when heading east', () => near(sunVector({ azimuth: 90, elevation: 0 }, 90), [0, 1, 0]))
  it('points up when the sun is overhead', () => near(sunVector({ azimuth: 200, elevation: 90 }, 45), [0, 0, 1]))
  it('is a unit vector', () => expect(Math.hypot(...sunVector({ azimuth: 123, elevation: 37 }, 211))).toBeCloseTo(1, 9))
})
