import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { floorPatch } from '@/cabin/light'
import {
  analyzeBusLayout,
  buildSeatedPersonGeometry,
  buildVehicleInterior,
  CABIN_FIT_MARGIN_PX,
  cabinCornersThree,
  computeFittedCamera,
  computeFrontIndicator,
  computeSeatCamera,
  defaultCabinYaw,
  defaultZoomMode,
  findBusDoorOpening,
  nearestWallFaces,
  projectPointToViewport,
  readCabinPalette,
  seatFocusTargetThree,
  seatHeadAndLapThree,
  seatModeDefaultYaw,
  vehicleUpholsteryColor,
  wholeVehicleToggleLabel,
} from '@/cabin/scene'
import { sunVector } from '@/core/sun'
import type { Vehicle } from '@/core/types'
import { VEHICLES } from '@/core/vehicles'
import type { ExposureStep } from '@/map/routeLayer'

const STEPS: readonly ExposureStep[] = [1, 2, 3, 4, 5]

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA)
  const lb = relativeLuminance(hexB)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

function geometryBounds(geom: THREE.BufferGeometry) {
  const pos = geom.getAttribute('position')
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  return { minX, maxX, minY, maxY, minZ, maxZ }
}

describe('computeFittedCamera (whole vehicle)', () => {
  const viewports: Array<[string, number, number]> = [
    ['desktop', 368, 260],
    ['phone', 343, 260],
  ]

  it('keeps all eight cabin corners inside the box with ~14 px margin and centred vertically/horizontally at 12 angles', () => {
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

          // Centred horizontally and vertically in the box
          expect((minX + maxX) * 0.5).toBeCloseTo(width * 0.5, 0)
          expect((minY + maxY) * 0.5).toBeCloseTo(height * 0.5, 0)

          const availW = width - 2 * CABIN_FIT_MARGIN_PX
          const availH = height - 2 * CABIN_FIT_MARGIN_PX
          const fillW = (maxX - minX) / availW
          const fillH = (maxY - minY) / availH
          expect(Math.max(fillW, fillH)).toBeGreaterThan(0.92)
        }
      }
    }
  })

  it('starts longer vehicles closer to broadside and defaults the bus to My seat', () => {
    expect(defaultCabinYaw('bus')).toBeGreaterThan(defaultCabinYaw('jeepney'))
    expect(defaultCabinYaw('jeepney')).toBeGreaterThan(defaultCabinYaw('car'))
    expect(defaultZoomMode('bus')).toBe('seat')
    expect(defaultZoomMode('van')).toBe('whole')
    expect(defaultZoomMode('jeepney')).toBe('whole')
    expect(defaultZoomMode('car')).toBe('whole')
    expect(wholeVehicleToggleLabel('bus')).toBe('Whole bus')
    expect(wholeVehicleToggleLabel('van')).toBe('Whole van')
    expect(wholeVehicleToggleLabel('jeepney')).toBe('Whole jeepney')
  })
})

describe('computeSeatCamera (My seat)', () => {
  it('keeps the active seat head and lap inside the box for every seat of every vehicle at 12 angles, with person >= 70 px tall', () => {
    const width = 340
    const height = 260

    for (const vehicle of Object.values(VEHICLES)) {
      for (const seat of vehicle.seats) {
        const target = seatFocusTargetThree(seat)
        const { head, lap, feet } = seatHeadAndLapThree(seat)

        for (let k = 0; k < 12; k++) {
          const yaw = (k * 30 * Math.PI) / 180
          const cam = computeSeatCamera(target, yaw, width, height)

          const pHead = projectPointToViewport(head, cam, width, height)
          const pLap = projectPointToViewport(lap, cam, width, height)
          const pCrown = projectPointToViewport([head[0], 1.2, head[2]], cam, width, height)
          const pFeet = projectPointToViewport(feet, cam, width, height)

          expect(pHead.inFront).toBe(true)
          expect(pLap.inFront).toBe(true)

          expect(pHead.x).toBeGreaterThanOrEqual(12)
          expect(pHead.x).toBeLessThanOrEqual(width - 12)
          expect(pHead.y).toBeGreaterThanOrEqual(12)
          expect(pHead.y).toBeLessThanOrEqual(height - 12)

          expect(pLap.x).toBeGreaterThanOrEqual(12)
          expect(pLap.x).toBeLessThanOrEqual(width - 12)
          expect(pLap.y).toBeGreaterThanOrEqual(12)
          expect(pLap.y).toBeLessThanOrEqual(height - 12)

          // Seated person is at least 70 px tall in a 340 px wide box
          const personHeightPx = Math.abs(pFeet.y - pCrown.y)
          expect(personHeightPx).toBeGreaterThanOrEqual(70)
        }
      }
    }
  })

  it('starts from the aisle side of the active seat', () => {
    const bus = VEHICLES.bus
    const leftSeat = bus.seats.find((s) => s.id === '5A')!
    const rightSeat = bus.seats.find((s) => s.id === '5E')!
    // Left-of-aisle seat -> camera starts on +X (aisle) side; right-of-aisle -> -X (aisle) side
    expect(Math.sin(seatModeDefaultYaw(bus, leftSeat))).toBeGreaterThan(0)
    expect(Math.sin(seatModeDefaultYaw(bus, rightSeat))).toBeLessThan(0)
  })

  it('places an edge arrow Front indicator inside the box in My seat mode', () => {
    const bus = VEHICLES.bus
    const seat = bus.seats.find((s) => s.id === '5C')!
    const width = 340
    const height = 260

    for (let k = 0; k < 12; k++) {
      const yaw = (k * 30 * Math.PI) / 180
      const cam = computeSeatCamera(seatFocusTargetThree(seat), yaw, width, height)
      const ind = computeFrontIndicator(bus, cam, width, height, 'seat')
      expect(ind.visible).toBe(true)
      expect(ind.isEdgeArrow).toBe(true)
      expect(ind.x).toBeGreaterThanOrEqual(10)
      expect(ind.x).toBeLessThanOrEqual(width - 10)
      expect(ind.y).toBeGreaterThanOrEqual(10)
      expect(ind.y).toBeLessThanOrEqual(height - 10)
    }
  })
})

describe('computeFrontIndicator (whole vehicle)', () => {
  it('places the Front label inside the box and away from passenger figures at default views', () => {
    const width = 368
    const height = 260

    for (const vehicle of Object.values(VEHICLES)) {
      const cam = computeFittedCamera(vehicle, defaultCabinYaw(vehicle.id), width, height)
      const label = computeFrontIndicator(vehicle, cam, width, height, 'whole')

      expect(label.visible).toBe(true)
      expect(label.isEdgeArrow).toBe(false)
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

describe('3 + 2 bus layout & interior geometry invariants', () => {
  it('derives 3 + 2 bench groups, 6-seat back bench, and real off-centre aisle from seat x gaps', () => {
    const bus = VEHICLES.bus
    const layout = analyzeBusLayout(bus)

    expect(layout.rows).toHaveLength(10)
    expect(layout.rows[0].leftGroup).toHaveLength(3)
    expect(layout.rows[0].rightGroup).toHaveLength(2)
    expect(layout.backBenchSeats).toHaveLength(6)
    // Aisle is between -0.205 and +0.595 -> centre at +0.195 (right of centre line)
    expect(layout.aisleCenterX).toBeCloseTo(0.195, 3)

    // Swapping 3 + 2 to 2 + 3 automatically flips the detected bench groups and aisle
    const mirrored: Vehicle = {
      ...bus,
      seats: bus.seats.map((s) => (s.isDriver ? s : { ...s, x: -s.x })),
    }
    const mirroredLayout = analyzeBusLayout(mirrored)
    expect(mirroredLayout.rows[0].leftGroup).toHaveLength(2)
    expect(mirroredLayout.rows[0].rightGroup).toHaveLength(3)
    expect(mirroredLayout.aisleCenterX).toBeCloseTo(-0.195, 3)
  })

  it('sits seat geometry cleanly on the floor and keeps everything inside the cabin for every vehicle', () => {
    const palette = readCabinPalette('light')

    for (const vehicle of Object.values(VEHICLES)) {
      const { seatRows, fittingsGeom, overheadRails } = buildVehicleInterior(
        THREE,
        vehicle,
        palette,
      )
      const hx = vehicle.width / 2
      const hy = vehicle.length / 2
      const tol = 1e-3

      expect(seatRows.length).toBeGreaterThan(0)

      let minSeatY = Infinity
      for (const row of seatRows) {
        const b = geometryBounds(row.geometry)
        row.geometry.dispose()
        if (b.minY < minSeatY) minSeatY = b.minY
        expect(b.minX).toBeGreaterThanOrEqual(-hx - tol)
        expect(b.maxX).toBeLessThanOrEqual(hx + tol)
        expect(b.minZ).toBeGreaterThanOrEqual(-hy - tol)
        expect(b.maxZ).toBeLessThanOrEqual(hy + tol)
        expect(b.minY).toBeGreaterThanOrEqual(-tol)
        expect(b.maxY).toBeLessThanOrEqual(vehicle.height + tol)
      }
      // Seat legs rest right on y = 0
      expect(minSeatY).toBeLessThanOrEqual(0.01)

      const fitBounds = geometryBounds(fittingsGeom)
      fittingsGeom.dispose()
      expect(fitBounds.minX).toBeGreaterThanOrEqual(-hx - tol)
      expect(fitBounds.maxX).toBeLessThanOrEqual(hx + tol)
      expect(fitBounds.minZ).toBeGreaterThanOrEqual(-hy - tol)
      expect(fitBounds.maxZ).toBeLessThanOrEqual(hy + tol)
      expect(fitBounds.minY).toBeGreaterThanOrEqual(-tol)
      expect(fitBounds.maxY).toBeLessThanOrEqual(vehicle.height + tol)

      if (vehicle.id === 'bus') {
        expect(overheadRails).toHaveLength(2)
        const railMeanX = (overheadRails[0].x + overheadRails[1].x) * 0.5
        expect(railMeanX).toBeCloseTo(analyzeBusLayout(vehicle).aisleCenterX, 3)
      }
      for (const rail of overheadRails) {
        const rb = geometryBounds(rail.geometry)
        rail.geometry.dispose()
        expect(rb.minX).toBeGreaterThanOrEqual(-hx - tol)
        expect(rb.maxX).toBeLessThanOrEqual(hx + tol)
        expect(rb.maxY).toBeLessThanOrEqual(vehicle.height + tol)
      }
    }
  })

  it('keeps seated person width <= 0.37 m (no overlap at 0.385 m bus spacing) and feet on floor', () => {
    const person = buildSeatedPersonGeometry(THREE, 0)
    const b = geometryBounds(person)
    person.dispose()

    expect(b.maxX - b.minX).toBeLessThanOrEqual(0.37)
    expect(b.minY).toBeGreaterThanOrEqual(-0.01)
    expect(b.minY).toBeLessThanOrEqual(0.05)
    expect(b.maxY).toBeGreaterThan(1.15)
    expect(b.maxY).toBeLessThan(1.25)
  })

  it('lets light enter through the open bus door onto the floor', () => {
    const bus = VEHICLES.bus
    const door = findBusDoorOpening(bus)
    expect(door).not.toBeNull()
    expect(door!.bottom).toBeLessThan(0.3)

    const patch = floorPatch(door!, bus, sunVector({ azimuth: 90, elevation: 45 }, 0))
    expect(patch).not.toBeNull()
    expect(patch!.length).toBeGreaterThanOrEqual(3)
  })
})

describe('nearestWallFaces & palette contrasts', () => {
  it('picks the two nearest wall faces in each viewing quadrant', () => {
    expect(new Set(nearestWallFaces(0.6))).toEqual(new Set(['right', 'back']))
    expect(new Set(nearestWallFaces(-0.6))).toEqual(new Set(['left', 'back']))
    expect(new Set(nearestWallFaces(2.5))).toEqual(new Set(['right', 'front']))
    expect(new Set(nearestWallFaces(-2.5))).toEqual(new Set(['left', 'front']))
  })

  it('maintains >= 3:1 outline contrast and shows soft sky by day (dimmer in dark) and dark blue at night', () => {
    const dark = readCabinPalette('dark')
    const light = readCabinPalette('light')

    expect(contrastRatio(dark.cabinOutline, dark.stageBg)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(dark.windowFrame, dark.stageBg)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(light.cabinOutline, light.stageBg)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(light.windowFrame, light.stageBg)).toBeGreaterThanOrEqual(3)

    // Soft sky by day, dimmer in dark, dark blue at night (never pure black)
    expect(relativeLuminance(light.skyDay)).toBeGreaterThan(relativeLuminance(dark.skyDay))
    expect(relativeLuminance(dark.skyDay)).toBeGreaterThan(relativeLuminance(dark.skyNight))
    expect(relativeLuminance(dark.skyDay)).toBeGreaterThan(relativeLuminance(dark.stageBg))
    expect(parseHexRgb(dark.skyNight)[2]).toBeGreaterThan(parseHexRgb(dark.skyNight)[0])
  })

  it('keeps every exposure colour distinct from every seat upholstery colour in light and dark themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      const palette = readCabinPalette(theme)
      const upholsteries = new Set([
        palette.upholsteryRed.toLowerCase(),
        palette.headrestRed.toLowerCase(),
        palette.seamRed.toLowerCase(),
        palette.upholsteryGrey.toLowerCase(),
        palette.headrestGrey.toLowerCase(),
        ...(['car', 'van', 'jeepney', 'bus'] as const).map((id) =>
          vehicleUpholsteryColor(id, palette).toLowerCase(),
        ),
      ])

      for (const step of STEPS) {
        const expHex = palette.steps[step].toLowerCase()
        expect(upholsteries.has(expHex)).toBe(false)

        const [er, eg, eb] = parseHexRgb(expHex)
        for (const uphHex of upholsteries) {
          const [ur, ug, ub] = parseHexRgb(uphHex)
          const rgbDist = Math.hypot(er - ur, eg - ug, eb - ub)
          expect(rgbDist).toBeGreaterThan(45)
        }
      }
    }
  })
})
