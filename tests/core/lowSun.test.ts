import { describe, expect, it } from 'vitest'
import { seatAdvice } from '../../src/components/verdict'
import { analyseTrip, seatExposure } from '../../src/core/exposure'
import type { Sample } from '../../src/core/types'
import { VEHICLES } from '../../src/core/vehicles'

/** A straight ride past Naga: compass heading, start hour (Philippine time) and length. */
function ride(date: string, hour: number, minutes: number, heading: number): Sample[] {
  const start = Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00+08:00`)
  return Array.from({ length: minutes }, (_, i) => ({
    timeMs: start + i * 60_000,
    durationS: 60,
    lng: 123.18,
    lat: 13.62,
    heading,
    distanceM: i * 500,
    ferry: false,
  })) as unknown as Sample[]
}

const RIDES: [number, number][] = [[6, 45], [6, 120], [7, 60], [8, 60], [15, 120], [16, 60], [16, 120], [17, 45]]
const HEADINGS = [0, 180, 20, 200]

describe('rides while the sun is low', () => {
  it('sunlight loses strength as it crosses the seats in between', () => {
    const { bus } = VEHICLES
    const seat = (id: string) => bus.seats.find((s) => s.id === id)!
    const lowFromRight: [number, number, number] = [Math.cos(0.15), 0, Math.sin(0.15)]
    expect(seatExposure(bus, seat('5E'), lowFromRight)).toBeGreaterThan(0.6)
    expect(seatExposure(bus, seat('5A'), lowFromRight)).toBeGreaterThan(0)
    expect(seatExposure(bus, seat('5A'), lowFromRight)).toBeLessThan(seatExposure(bus, seat('5E'), lowFromRight))
  })

  it('never sends people to the sunny side', () => {
    const sunny: string[] = []
    let rides = 0
    for (const vehicle of Object.values(VEHICLES)) {
      for (const date of ['2026-03-21', '2026-12-29']) {
        for (const heading of HEADINGS) {
          for (const [hour, minutes] of RIDES) {
            rides += 1
            const { side } = seatAdvice(analyseTrip(vehicle, ride(date, hour, minutes, heading)), vehicle)
            const sunnySide = heading < 90 === hour < 12 ? 'right' : 'left'
            if (side === sunnySide) sunny.push(`${vehicle.id} ${date} ${hour}:00 heading ${heading}`)
          }
        }
      }
    }
    expect(rides).toBe(256)
    expect(sunny.length, sunny.join('\n')).toBe(0)
  })

  it('never names seats on the opposite side from the headline', () => {
    for (const vehicle of Object.values(VEHICLES)) {
      for (const heading of HEADINGS) {
        for (const [hour, minutes] of RIDES) {
          const advice = seatAdvice(analyseTrip(vehicle, ride('2026-12-29', hour, minutes, heading)), vehicle)
          if (advice.headline === 'Sit on the left.') expect(advice.detail).not.toMatch(/right (window|bench|aisle)/i)
          if (advice.headline === 'Sit on the right.') expect(advice.detail).not.toMatch(/left (window|bench|aisle)|by the left/i)
        }
      }
    }
  })
})
