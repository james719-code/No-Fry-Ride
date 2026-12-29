import { describe, expect, it } from 'vitest'
import {
  CABIN_FIT_MARGIN_PX,
  cabinCornersThree,
  computeFittedCamera,
  computeFrontLabelPosition,
  defaultCabinYaw,
  nearestWallFaces,
  projectPointToViewport,
  readCabinPalette,
} from '@/cabin/scene'
import { VEHICLES } from '@/core/vehicles'

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '')
  const channels = [0, 2, 4].map((offset) => {
    const s = parseInt(clean.slice(offset, offset + 2), 16) / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA)
  const lb = relativeLuminance(hexB)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

describe('computeFittedCamera', () => {
  const viewports: Array<[string, number, number]> = [
    ['desktop', 368, 260],
    ['phone', 343, 260],
  ]

  it('keeps all eight cabin corners inside the box with ~14 px margin for every vehicle at 12 angles', () => {
    for (const vehicle of Object.values(VEHICLES)) {
      const corners = cabinCornersThree(vehicle)

      for (const [, width, height] of viewports) {
        for (let k = 0; k < 12; k++) {
          const yaw = (k * 30 * Math.PI) / 180
          const cam = computeFittedCamera(vehicle, yaw, width, height, CABIN_FIT_MARGIN_PX)

          let minX = Infinity
          let maxX = -Infinity
          let minY = Infinity
          let maxY = -Infinity

          for (const corner of corners) {
            const p = projectPointToViewport(corner, cam, width, height)
            expect(p.inFront).toBe(true)
            expect(p.x).toBeGreaterThanOrEqual(CABIN_FIT_MARGIN_PX - 0.5)
            expect(p.x).toBeLessThanOrEqual(width - CABIN_FIT_MARGIN_PX + 0.5)
            expect(p.y).toBeGreaterThanOrEqual(CABIN_FIT_MARGIN_PX - 0.5)
            expect(p.y).toBeLessThanOrEqual(height - CABIN_FIT_MARGIN_PX + 0.5)

            if (p.x < minX) minX = p.x
            if (p.x > maxX) maxX = p.x
            if (p.y < minY) minY = p.y
            if (p.y > maxY) maxY = p.y
          }

          // Cabin should actually fill the box along its tight axis (not stay tiny)
          const availW = width - 2 * CABIN_FIT_MARGIN_PX
          const availH = height - 2 * CABIN_FIT_MARGIN_PX
          const fillW = (maxX - minX) / availW
          const fillH = (maxY - minY) / availH
          expect(Math.max(fillW, fillH)).toBeGreaterThan(0.92)
        }
      }
    }
  })

  it('starts longer vehicles closer to broadside so the bus spans across the width', () => {
    expect(defaultCabinYaw('bus')).toBeGreaterThan(defaultCabinYaw('jeepney'))
    expect(defaultCabinYaw('jeepney')).toBeGreaterThan(defaultCabinYaw('car'))

    const bus = VEHICLES.bus
    const width = 368
    const height = 260
    const cam = computeFittedCamera(bus, defaultCabinYaw('bus'), width, height)
    const xs = cabinCornersThree(bus).map(
      (c) => projectPointToViewport(c, cam, width, height).x,
    )
    const spanPx = Math.max(...xs) - Math.min(...xs)
    expect(spanPx).toBeGreaterThan((width - 2 * CABIN_FIT_MARGIN_PX) * 0.9)
  })
})

describe('computeFrontLabelPosition', () => {
  it('places the Front label inside the box and away from passenger figures at default views', () => {
    const width = 368
    const height = 260

    for (const vehicle of Object.values(VEHICLES)) {
      const cam = computeFittedCamera(vehicle, defaultCabinYaw(vehicle.id), width, height)
      const label = computeFrontLabelPosition(vehicle, cam, width, height)

      expect(label.visible).toBe(true)
      expect(label.x).toBeGreaterThanOrEqual(20)
      expect(label.x).toBeLessThanOrEqual(width - 20)
      expect(label.y).toBeGreaterThanOrEqual(10)
      expect(label.y).toBeLessThanOrEqual(height - 10)

      for (const seat of vehicle.seats) {
        const fig = projectPointToViewport([seat.x, 0.85, -seat.y], cam, width, height)
        const dist = Math.hypot(label.x - fig.x, label.y - fig.y)
        expect(dist).toBeGreaterThan(22)
      }
    }
  })
})

describe('nearestWallFaces & readCabinPalette', () => {
  it('picks the two nearest wall faces in each viewing quadrant', () => {
    expect(new Set(nearestWallFaces(0.6))).toEqual(new Set(['right', 'back']))
    expect(new Set(nearestWallFaces(-0.6))).toEqual(new Set(['left', 'back']))
    expect(new Set(nearestWallFaces(2.5))).toEqual(new Set(['right', 'front']))
    expect(new Set(nearestWallFaces(-2.5))).toEqual(new Set(['left', 'front']))
  })

  it('maintains at least 3:1 contrast for the cabin outline against the card in dark and light themes', () => {
    const dark = readCabinPalette('dark')
    expect(contrastRatio(dark.cabinOutline, dark.stageBg)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(dark.windowFrame, dark.stageBg)).toBeGreaterThanOrEqual(3)

    const light = readCabinPalette('light')
    expect(contrastRatio(light.cabinOutline, light.stageBg)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(light.windowFrame, light.stageBg)).toBeGreaterThanOrEqual(3)
  })
})
