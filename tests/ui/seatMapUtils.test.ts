import { describe, expect, it } from 'vitest'
import {
  computeVehicleLayout,
  exposureStep,
  findNextSeat,
} from '../../src/components/seatMapUtils'
import type { Vehicle } from '../../src/core/types'

const SAMPLE_CAR: Vehicle = {
  id: 'car',
  label: 'Car',
  width: 1.8,
  length: 3.0,
  height: 1.4,
  openings: [
    { face: 'front', from: -0.7, to: 0.7, bottom: 0.6, top: 1.25 },
    { face: 'left', from: -1.0, to: 0.9, bottom: 0.6, top: 1.25 },
    { face: 'right', from: -1.0, to: 0.9, bottom: 0.6, top: 1.25 },
    { face: 'back', from: -0.6, to: 0.6, bottom: 0.7, top: 1.25 },
  ],
  seats: [
    { id: 'D', label: 'Driver', x: -0.45, y: 0.5, facing: 0, isDriver: true },
    { id: '1B', label: 'Front passenger', x: 0.45, y: 0.5, facing: 0 },
    { id: '2A', label: 'Back left', x: -0.45, y: -0.6, facing: 0 },
    { id: '2B', label: 'Back middle', x: 0, y: -0.6, facing: 0 },
    { id: '2C', label: 'Back right', x: 0.45, y: -0.6, facing: 0 },
  ],
}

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
    // From back-right (2C), up goes to front-passenger (1B)
    expect(findNextSeat(SAMPLE_CAR.seats, '2C', 'up')?.id).toBe('1B')
    // From front-passenger (1B), left cannot select the driver seat (D)
    expect(findNextSeat(SAMPLE_CAR.seats, '1B', 'left')?.id).toBe('2B')
    // Back row left/right navigation
    expect(findNextSeat(SAMPLE_CAR.seats, '2A', 'right')?.id).toBe('2B')
    expect(findNextSeat(SAMPLE_CAR.seats, '2B', 'right')?.id).toBe('2C')
    expect(findNextSeat(SAMPLE_CAR.seats, '2C', 'left')?.id).toBe('2B')
    // From back-left (2A), pressing up skips driver D and reaches front passenger 1B
    expect(findNextSeat(SAMPLE_CAR.seats, '2A', 'up')?.id).toBe('1B')
    // Nothing further right from 2C
    expect(findNextSeat(SAMPLE_CAR.seats, '2C', 'right')).toBeNull()
  })
})

describe('computeVehicleLayout', () => {
  it('places front (+y) at top and right (+x) at right, and maps all openings', () => {
    const layout = computeVehicleLayout(SAMPLE_CAR)
    const frontRight = layout.seats.find((s) => s.seat.id === '1B')!
    const backLeft = layout.seats.find((s) => s.seat.id === '2A')!

    expect(frontRight.cy).toBeLessThan(backLeft.cy) // front is closer to top
    expect(frontRight.cx).toBeGreaterThan(backLeft.cx) // right is further right
    expect(layout.windows).toHaveLength(SAMPLE_CAR.openings.length)
  })
})
