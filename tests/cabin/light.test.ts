import { describe, expect, it } from 'vitest'
import { floorPatch, lightShaftFaces, type CabinBox, type Point2 } from '@/cabin/light'
import { sunVector } from '@/core/sun'
import type { Opening } from '@/core/types'
import { VEHICLES } from '@/core/vehicles'

const cabin: CabinBox = { width: 2, length: 4, height: 1.5 }
const rightWindow: Opening = { face: 'right', from: -1, to: 1, bottom: 0.5, top: 1.0 }
const leftWindow: Opening = { face: 'left', from: -1, to: 1, bottom: 0.5, top: 1.0 }
const frontWindow: Opening = { face: 'front', from: -0.6, to: 0.6, bottom: 0.7, top: 1.2 }
const backWindow: Opening = { face: 'back', from: -0.6, to: 0.6, bottom: 0.4, top: 1.2 }

function sun(azimuth: number, elevation: number, heading = 0) {
  return sunVector({ azimuth, elevation }, heading)
}

function hasCorner(poly: readonly Point2[], expected: Point2, tol = 1e-6): boolean {
  return poly.some(
    ([x, y]) => Math.abs(x - expected[0]) <= tol && Math.abs(y - expected[1]) <= tol,
  )
}

describe('floorPatch', () => {
  it('sun from the right at 45 degrees gives a floor patch to the left of a right-hand window with exact corners', () => {
    const patch = floorPatch(rightWindow, cabin, sun(90, 45))
    expect(patch).not.toBeNull()
    expect(patch).toHaveLength(4)

    // Right wall is x = +1. At 45 deg, dx/dz = 1:
    // bottom (z = 0.5) lands at x = 0.5; top (z = 1.0) lands at x = 0.0; y spans [-1, 1].
    const expectedCorners: Point2[] = [
      [0, -1],
      [0.5, -1],
      [0.5, 1],
      [0, 1],
    ]
    for (const corner of expectedCorners) {
      expect(hasCorner(patch!, corner)).toBe(true)
    }
    for (const [x] of patch!) {
      expect(x).toBeLessThan(cabin.width / 2)
    }
  })

  it('sun from the left gives null for a right-hand window', () => {
    expect(floorPatch(rightWindow, cabin, sun(270, 45))).toBeNull()
    expect(floorPatch(rightWindow, cabin, sun(270, 15))).toBeNull()
  })

  it('sun from the right gives null for a left-hand window, and sun from the left lights it', () => {
    expect(floorPatch(leftWindow, cabin, sun(90, 45))).toBeNull()
    const patch = floorPatch(leftWindow, cabin, sun(270, 45))
    expect(patch).not.toBeNull()
    expect(hasCorner(patch!, [-0.5, -1])).toBe(true)
    expect(hasCorner(patch!, [0, 1])).toBe(true)
  })

  it('projects front and back windows onto the cabin floor when lit', () => {
    const front = floorPatch(frontWindow, cabin, sun(0, 45))
    expect(front).not.toBeNull()
    // Front wall is y = +2; bottom z=0.7 -> y=1.3, top z=1.2 -> y=0.8
    expect(hasCorner(front!, [-0.6, 1.3])).toBe(true)
    expect(hasCorner(front!, [0.6, 0.8])).toBe(true)
    expect(floorPatch(frontWindow, cabin, sun(180, 45))).toBeNull()

    const back = floorPatch(backWindow, cabin, sun(180, 45))
    expect(back).not.toBeNull()
    // Back wall is y = -2; bottom z=0.4 -> y=-1.6, top z=1.2 -> y=-0.8
    expect(hasCorner(back!, [-0.6, -1.6])).toBe(true)
    expect(hasCorner(back!, [0.6, -0.8])).toBe(true)
    expect(floorPatch(backWindow, cabin, sun(0, 45))).toBeNull()
  })

  it('a sun straight overhead gives no patch', () => {
    expect(floorPatch(rightWindow, cabin, sun(90, 90))).toBeNull()
    expect(floorPatch(leftWindow, cabin, sun(270, 90))).toBeNull()
    expect(floorPatch(frontWindow, cabin, [0, 0, 1])).toBeNull()
    expect(floorPatch(backWindow, cabin, [0, 0, 1])).toBeNull()
  })

  it('sun at or below the horizon gives null', () => {
    expect(floorPatch(rightWindow, cabin, sun(90, 0))).toBeNull()
    expect(floorPatch(rightWindow, cabin, sun(90, -1))).toBeNull()
    expect(floorPatch(rightWindow, cabin, sun(90, -35))).toBeNull()
    expect(floorPatch(rightWindow, cabin, [1, 0, 0])).toBeNull()
  })

  it('clips low-angle patches to the cabin floor and returns null when the beam hits the opposite wall above the floor', () => {
    // At 20 deg: tan(20) ~= 0.364; z=0.5 projects to x = 1 - 1.374 = -0.374 (inside),
    // z=1.0 projects to x = 1 - 2.747 = -1.747 (outside -> clipped to -1)
    const clipped = floorPatch(rightWindow, cabin, sun(90, 20))
    expect(clipped).not.toBeNull()
    const minX = Math.min(...clipped!.map(([x]) => x))
    expect(minX).toBeCloseTo(-cabin.width / 2, 6)

    // At 5 deg: tan(5) ~= 0.0875; even z=0.5 projects to x = 1 - 5.71 = -4.71 < -1 -> misses floor
    expect(floorPatch(rightWindow, cabin, sun(90, 5))).toBeNull()
  })

  it('patches never leave the cabin floor for any vehicle, opening, or sun angle', () => {
    for (const vehicle of Object.values(VEHICLES)) {
      const hx = vehicle.width / 2
      const hy = vehicle.length / 2

      for (let az = 0; az < 360; az += 30) {
        for (let el = -10; el <= 90; el += 10) {
          const dir = sun(az, el)
          for (const opening of vehicle.openings) {
            const patch = floorPatch(opening, vehicle, dir)
            if (el <= 0 || el === 90) {
              expect(patch).toBeNull()
              continue
            }
            if (!patch) continue

            expect(patch.length).toBeGreaterThanOrEqual(3)
            for (const [x, y] of patch) {
              expect(x).toBeGreaterThanOrEqual(-hx - 1e-9)
              expect(x).toBeLessThanOrEqual(hx + 1e-9)
              expect(y).toBeGreaterThanOrEqual(-hy - 1e-9)
              expect(y).toBeLessThanOrEqual(hy + 1e-9)
            }
          }
        }
      }
    }
  })
})

describe('lightShaftFaces', () => {
  it('stays strictly inside the cabin box including low sun hitting the opposite wall', () => {
    // Low sun (5 deg) misses the floor but still casts a shaft across the cabin to the opposite wall
    const lowShaft = lightShaftFaces(rightWindow, cabin, sun(90, 5))
    expect(lowShaft).not.toBeNull()
    expect(lowShaft!.length).toBeGreaterThan(0)
    for (const face of lowShaft!) {
      for (const [x, y, z] of face) {
        expect(x).toBeGreaterThanOrEqual(-cabin.width / 2 - 1e-9)
        expect(x).toBeLessThanOrEqual(cabin.width / 2 + 1e-9)
        expect(y).toBeGreaterThanOrEqual(-cabin.length / 2 - 1e-9)
        expect(y).toBeLessThanOrEqual(cabin.length / 2 + 1e-9)
        expect(z).toBeGreaterThanOrEqual(-1e-9)
        expect(z).toBeLessThanOrEqual(cabin.height + 1e-9)
      }
    }
  })

  it('returns null when the sun is overhead, below horizon, or on the wrong side', () => {
    expect(lightShaftFaces(rightWindow, cabin, sun(90, 90))).toBeNull()
    expect(lightShaftFaces(rightWindow, cabin, sun(90, -5))).toBeNull()
    expect(lightShaftFaces(rightWindow, cabin, sun(270, 35))).toBeNull()
  })
})
