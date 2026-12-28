import { describe, expect, it } from 'vitest'
import {
  computeVehicleLayout,
  exposureStep,
  findNextSeat,
  seatShapePath,
} from '../../src/components/seatMapUtils'
import { VEHICLES } from '../../src/core/vehicles'

describe('exposureStep', () => {
  it('maps sun ratio across the 5-step shade-to-sun scale', () => {
    expect(exposureStep(0, 40)).toBe(1)
    expect(exposureStep(2, 40)).toBe(1) // 5%
    expect(exposureStep(8, 40)).toBe(2) // 20%
    expect(exposureStep(18, 40)).toBe(3) // 45%
    expect(exposureStep(26, 40)).toBe(4) // 65%
    expect(exposureStep(36, 40)).toBe(5) // 90%
    expect(exposureStep(10, 0)).toBe(1)
  })
})

describe('findNextSeat', () => {
  it('moves in 2D vehicle coordinates and skips the driver seat', () => {
    const car = VEHICLES.car
    expect(findNextSeat(car.seats, '2C', 'up')?.id).toBe('1B')
    // From front-passenger (1B), left cannot select driver (1A)
    expect(findNextSeat(car.seats, '1B', 'left')?.id).toBe('2B')
    expect(findNextSeat(car.seats, '2A', 'right')?.id).toBe('2B')
    expect(findNextSeat(car.seats, '2B', 'right')?.id).toBe('2C')
    expect(findNextSeat(car.seats, '2C', 'left')?.id).toBe('2B')
    expect(findNextSeat(car.seats, '2A', 'up')?.id).toBe('1B')
    expect(findNextSeat(car.seats, '2C', 'right')).toBeNull()
  })
})

describe('computeVehicleLayout', () => {
  it('places front (+y) at top and right (+x) at right, and keeps car compact (~260px)', () => {
    const layout = computeVehicleLayout(VEHICLES.car)
    const frontRight = layout.seats.find((s) => s.seat.id === '1B')!
    const backLeft = layout.seats.find((s) => s.seat.id === '2A')!

    expect(frontRight.cy).toBeLessThan(backLeft.cy)
    expect(frontRight.cx).toBeGreaterThan(backLeft.cx)
    expect(layout.windows).toHaveLength(VEHICLES.car.openings.length)
    expect(layout.viewHeight).toBeGreaterThanOrEqual(230)
    expect(layout.viewHeight).toBeLessThanOrEqual(280)
    expect(layout.door).toBeNull()
    expect(layout.hasOpenBack).toBe(false)
  })

  it('squeezes bus rows to fit around ~520-560 viewBox height with a right-side door', () => {
    const layout = computeVehicleLayout(VEHICLES.bus)
    expect(layout.viewHeight).toBeGreaterThanOrEqual(480)
    expect(layout.viewHeight).toBeLessThanOrEqual(570)
    expect(layout.door).not.toBeNull()
    expect(layout.door!.x).toBe(layout.cabinX + layout.cabinWidth)

    const row1 = layout.seats.find((s) => s.seat.id === '1A')!
    const row2 = layout.seats.find((s) => s.seat.id === '2A')!
    const visualGap = row2.cy - row1.cy - row1.height
    expect(visualGap).toBeGreaterThanOrEqual(5)
    expect(visualGap).toBeLessThanOrEqual(11)
  })

  it('marks jeepney with an open back and van with a right-side door', () => {
    const jeep = computeVehicleLayout(VEHICLES.jeepney)
    expect(jeep.hasOpenBack).toBe(true)

    const van = computeVehicleLayout(VEHICLES.van)
    expect(van.door).not.toBeNull()
    expect(van.hasOpenBack).toBe(false)
  })

  it('generates a closed seat silhouette path', () => {
    const d = seatShapePath(40, 34)
    expect(d.startsWith('M ')).toBe(true)
    expect(d.endsWith('Z')).toBe(true)
  })
})
