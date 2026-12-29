import { describe, expect, it } from 'vitest'
import { analyseTrip, seatExposure } from '../../src/core/exposure'
import { sunVector } from '../../src/core/sun'
import type { Sample, Seat, Vehicle } from '../../src/core/types'
import { VEHICLES } from '../../src/core/vehicles'

const box: Vehicle = {
  id: 'car', label: 'Box', width: 2, length: 4, height: 1.5,
  openings: [
    { face: 'left', from: -2, to: 2, bottom: 0.4, top: 1.4 },
    { face: 'right', from: -2, to: 2, bottom: 0.4, top: 1.4 },
  ],
  seats: [
    { id: 'L', label: 'Left', x: -0.7, y: 0, facing: 0 },
    { id: 'R', label: 'Right', x: 0.7, y: 0, facing: 0 },
  ],
}
const [L, R] = box.seats
const sun = (azimuth: number, elevation: number, heading = 0) => sunVector({ azimuth, elevation }, heading)
const seat = (v: Vehicle, f: (s: Seat) => boolean) => v.seats.filter((s) => !s.isDriver).filter(f)

describe('seatExposure', () => {
  it('is zero with the sun overhead, below the horizon, or behind a wall', () => {
    expect(seatExposure(box, R, sun(90, 90))).toBe(0)
    expect(seatExposure(box, R, sun(90, -1))).toBe(0)
    expect(seatExposure(box, R, sun(0, 5))).toBe(0) // no front window in this box
  })
  it('at mid height lights the near seat more than the far seat', () => {
    expect(seatExposure(box, R, sun(90, 45))).toBeGreaterThan(seatExposure(box, L, sun(90, 45)))
  })
  it('a low sun crosses the cabin and reaches both', () => {
    expect(seatExposure(box, L, sun(90, 3))).toBeGreaterThan(0)
    expect(seatExposure(box, R, sun(90, 3))).toBeGreaterThan(0)
  })
  it('mirrors when the vehicle turns round', () => {
    for (const el of [5, 20, 40, 60]) expect(seatExposure(box, R, sun(90, el, 0))).toBeCloseTo(seatExposure(box, L, sun(90, el, 180)), 9)
  })
  it('stays between 0 and 1', () => {
    for (const v of Object.values(VEHICLES)) for (const s of v.seats) for (let az = 0; az < 360; az += 15) for (let el = 0; el <= 90; el += 10) {
      const e = seatExposure(v, s, sun(az, el))
      expect(e >= 0 && e <= 1).toBe(true)
    }
  })
})

describe('VEHICLES', () => {
  const all = Object.values(VEHICLES)
  it('has the four vehicles, keyed by id', () => {
    expect(Object.keys(VEHICLES).sort()).toEqual(['bus', 'car', 'jeepney', 'van'])
    for (const [k, v] of Object.entries(VEHICLES)) expect(v.id).toBe(k)
  })
  it('has the driver on the left (the Philippines drives on the right)', () => {
    for (const v of all) {
      const d = v.seats.filter((s) => s.isDriver)
      expect(d).toHaveLength(1)
      expect(d[0].x).toBeLessThan(0)
      expect(d[0].facing).toBe(0)
    }
  })
  it('keeps seats and windows inside the cabin, seats apart, ids unique', () => {
    for (const v of all) {
      expect(new Set(v.seats.map((s) => s.id)).size).toBe(v.seats.length)
      for (const s of v.seats) {
        expect(Math.abs(s.x)).toBeLessThan(v.width / 2 - 0.15)
        expect(Math.abs(s.y)).toBeLessThan(v.length / 2 - 0.2)
      }
      v.seats.forEach((a, i) => v.seats.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.38)))
      for (const o of v.openings) {
        const half = (o.face === 'left' || o.face === 'right' ? v.length : v.width) / 2
        expect(o.from).toBeGreaterThanOrEqual(-half)
        expect(o.to).toBeLessThanOrEqual(half)
        expect(o.from).toBeLessThan(o.to)
        expect(o.bottom).toBeLessThan(o.top)
        expect(o.top).toBeLessThanOrEqual(v.height)
      }
    }
  })
  it('seats passengers: car 5, van about 14, jeepney about 18, bus about 57', () => {
    const n = (id: keyof typeof VEHICLES) => VEHICLES[id].seats.length
    expect(n('car')).toBe(5)
    expect(n('van')).toBeGreaterThanOrEqual(11)
    expect(n('van')).toBeLessThanOrEqual(16)
    expect(n('jeepney')).toBeGreaterThanOrEqual(16)
    expect(n('jeepney')).toBeLessThanOrEqual(24)
    expect(n('bus')).toBeGreaterThanOrEqual(40)
    expect(n('bus')).toBeLessThanOrEqual(65)
  })
  it('jeepney benches face inward, and a low sun reaches the far bench through the opposite windows', () => {
    const v = VEHICLES.jeepney
    const left = seat(v, (s) => s.facing === 90)
    const right = seat(v, (s) => s.facing === 270)
    expect(left.length).toBe(right.length)
    expect(left.every((s) => s.x < 0) && right.every((s) => s.x > 0)).toBe(true)
    expect(Math.max(...left.map((s) => seatExposure(v, s, sun(90, 10))))).toBeGreaterThan(0)
  })
  it.each(['car', 'van', 'bus'] as const)('%s: right window seats get more morning sun heading north', (id) => {
    const v = VEHICLES[id]
    const avg = (ss: Seat[]) => ss.reduce((a, s) => a + seatExposure(v, s, sun(90, 35)), 0) / ss.length
    const maxX = Math.max(...v.seats.map((s) => s.x)), minX = Math.min(...v.seats.map((s) => s.x))
    expect(avg(seat(v, (s) => s.x === maxX))).toBeGreaterThan(avg(seat(v, (s) => s.x === minX)))
  })
})

describe('analyseTrip', () => {
  const at = (iso: string, heading: number, ferry = false): Sample => ({ lng: 123.19, lat: 13.62, heading, timeMs: Date.parse(iso), durationS: 15, distanceM: 0, ferry })
  const trip = (iso: string, heading: number, n = 40, ferry = false) => Array.from({ length: n }, () => at(iso, heading, ferry))
  const MORNING = '2026-03-20T00:00:00Z' // 8 am in Naga, sun in the east
  const NIGHT = '2026-03-20T14:00:00Z'

  it('northbound in the morning: sit on the left', () => {
    const r = analyseTrip(box, trip(MORNING, 0))
    expect(r.bestSeatId).toBe('L')
    expect(r.seatMatters).toBe(true)
    expect(r.roadMinutes).toBeCloseTo(10, 6)
    expect(r.seats.map((s) => s.seatId)).toEqual(['L', 'R'])
    expect(r.seats[0].exposure).toHaveLength(40)
  })
  it('southbound in the morning: sit on the right', () => expect(analyseTrip(box, trip(MORNING, 180)).bestSeatId).toBe('R'))
  it('at night nobody is in the sun and the seat does not matter', () => {
    const r = analyseTrip(box, trip(NIGHT, 0))
    expect(r.seats.every((s) => s.sunMinutes === 0 && s.weightedMinutes === 0)).toBe(true)
    expect(r.seatMatters).toBe(false)
  })
  it('leaves ferry time out of everything but keeps the sample slots', () => {
    const r = analyseTrip(box, [...trip(MORNING, 0, 10, true), ...trip(MORNING, 0, 4)])
    expect(r.roadMinutes).toBeCloseTo(1, 6)
    expect(r.seats[1].exposure).toHaveLength(14)
    expect(r.seats[1].exposure.slice(0, 10).every((e) => e === 0)).toBe(true)
    expect(r.seats[1].sunMinutes).toBeCloseTo(1, 6)
  })
  it('never recommends the driver seat', () => {
    for (const h of [0, 90, 180, 270]) for (const v of Object.values(VEHICLES)) {
      const best = analyseTrip(v, trip(MORNING, h, 4)).bestSeatId
      expect(v.seats.find((s) => s.id === best)?.isDriver).toBeFalsy()
    }
  })
  it('counts sunMinutes at least as high as weightedMinutes', () => {
    for (const s of analyseTrip(VEHICLES.bus, trip(MORNING, 30)).seats) expect(s.sunMinutes).toBeGreaterThanOrEqual(s.weightedMinutes - 1e-9)
  })
  it('can take a shade factor per sample for buildings', () => {
    const s = trip(MORNING, 0, 4)
    expect(analyseTrip(box, s, [0, 0, 1, 1]).seats[1].sunMinutes).toBeCloseTo(0.5, 6)
  })
})
