import type * as THREE from 'three'
import type { Face, Opening, Seat, Vec3, Vehicle, VehicleId } from '@/core/types'
import { readRoutePalette, type ExposureScale } from '@/map/routeLayer'
import type { MapTheme } from '@/map/style'
import { openingCorners } from './light'

const DEG2RAD = Math.PI / 180

export interface CabinPalette {
  stageBg: string
  floor: string
  aisle: string
  aisleRib: string
  bodyPaint: string
  stripeRed: string
  cabinOutline: string
  windowFrame: string
  dividerLine: string
  skyDay: string
  skyNight: string
  upholsteryRed: string
  headrestRed: string
  seamRed: string
  upholsteryGrey: string
  headrestGrey: string
  metalDark: string
  metalRail: string
  dashboard: string
  grabYellow: string
  activeOutline: string
  sunPatch: string
  sunPatchBorder: string
  sunShaft: string
  sunWindowOutline: string
  steps: ExposureScale
}

function readCssColor(name: string, fallback: string): string {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return fallback
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) || /^rgba?\(/i.test(value)) {
    return value
  }
  return fallback
}

export function readCabinPalette(theme: MapTheme): CabinPalette {
  const routePalette = readRoutePalette(theme)
  if (theme === 'dark') {
    return {
      stageBg: readCssColor('--card', '#1B2533'),
      floor: '#28364A',
      aisle: '#1E2A3A',
      aisleRib: '#33445B',
      bodyPaint: '#AEB9C7',
      stripeRed: '#A93840',
      cabinOutline: '#95A9C4',
      windowFrame: '#C5D5E8',
      dividerLine: '#8FA4BE',
      skyDay: '#3B5875',
      skyNight: '#13233B',
      upholsteryRed: '#982B34',
      headrestRed: '#7E2129',
      seamRed: '#5C161D',
      upholsteryGrey: '#536071',
      headrestGrey: '#455161',
      metalDark: '#3B4858',
      metalRail: '#9FB0C4',
      dashboard: '#27313E',
      grabYellow: '#E2B61F',
      activeOutline: '#FFFFFF',
      sunPatch: '#F7D252',
      sunPatchBorder: '#F5B52E',
      sunShaft: '#FFE37A',
      sunWindowOutline: '#F5A623',
      steps: routePalette.steps,
    }
  }
  return {
    stageBg: readCssColor('--card', '#FCFBF7'),
    floor: '#EAE4D8',
    aisle: '#CFC8BC',
    aisleRib: '#B7B0A4',
    bodyPaint: '#DFE2E6',
    stripeRed: '#B3262E',
    cabinOutline: '#55606E',
    windowFrame: '#333F4F',
    dividerLine: '#636E7C',
    skyDay: '#D4EAFA',
    skyNight: '#1A3154',
    upholsteryRed: '#A3222B',
    headrestRed: '#891B23',
    seamRed: '#69151C',
    upholsteryGrey: '#8B929B',
    headrestGrey: '#747B84',
    metalDark: '#47515E',
    metalRail: '#7E8896',
    dashboard: '#3D4550',
    grabYellow: '#D9A600',
    activeOutline: '#141A22',
    sunPatch: '#FFE169',
    sunPatchBorder: '#E59B1B',
    sunShaft: '#FFE169',
    sunWindowOutline: '#D97B12',
    steps: routePalette.steps,
  }
}

/** Returns the seat upholstery hex colour used for a vehicle in a given theme. */
export function vehicleUpholsteryColor(
  vehicleId: VehicleId,
  palette: CabinPalette,
): string {
  return vehicleId === 'bus' || vehicleId === 'jeepney'
    ? palette.upholsteryRed
    : palette.upholsteryGrey
}

function hexToLinearRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const out: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    const s = parseInt(clean.slice(i * 2, i * 2 + 2), 16) / 255
    out[i] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return out
}

export interface MergedBuilder {
  positions: number[]
  colors: number[]
}

export function createMergedBuilder(): MergedBuilder {
  return { positions: [], colors: [] }
}

function appendGeometry(
  builder: MergedBuilder,
  geom: THREE.BufferGeometry,
  matrix: THREE.Matrix4 | null,
  baseRgb: [number, number, number],
  sideDarken = 0.78,
): void {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom
  const posAttr = nonIndexed.getAttribute('position')
  const normAttr = nonIndexed.getAttribute('normal')

  const m = matrix?.elements
  const count = posAttr.count
  const [br, bg, bb] = baseRgb

  for (let i = 0; i < count; i++) {
    let x = posAttr.getX(i)
    let y = posAttr.getY(i)
    let z = posAttr.getZ(i)
    let nx = normAttr ? normAttr.getX(i) : 0
    let ny = normAttr ? normAttr.getY(i) : 1
    let nz = normAttr ? normAttr.getZ(i) : 0

    if (m) {
      const tx = m[0] * x + m[4] * y + m[8] * z + m[12]
      const ty = m[1] * x + m[5] * y + m[9] * z + m[13]
      const tz = m[2] * x + m[6] * y + m[10] * z + m[14]
      x = tx
      y = ty
      z = tz

      const tnx = m[0] * nx + m[4] * ny + m[8] * nz
      const tny = m[1] * nx + m[5] * ny + m[9] * nz
      const tnz = m[2] * nx + m[6] * ny + m[10] * nz
      const nLen = Math.hypot(tnx, tny, tnz)
      if (nLen > 1e-8) {
        nx = tnx / nLen
        ny = tny / nLen
        nz = tnz / nLen
      }
    }

    const raw = 0.84 + 0.16 * ny + 0.05 * (-nz) + 0.03 * nx
    const shade = Math.max(sideDarken, Math.min(1.0, raw))

    builder.positions.push(x, y, z)
    builder.colors.push(br * shade, bg * shade, bb * shade)
  }

  if (nonIndexed !== geom) {
    nonIndexed.dispose()
  }
}

function finalizeMergedGeometry(
  Three: typeof THREE,
  builder: MergedBuilder,
): THREE.BufferGeometry {
  const geom = new Three.BufferGeometry()
  geom.setAttribute(
    'position',
    new Three.Float32BufferAttribute(builder.positions, 3),
  )
  geom.setAttribute('color', new Three.Float32BufferAttribute(builder.colors, 3))
  return geom
}

function makeTransform(
  Three: typeof THREE,
  px: number,
  py: number,
  pz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  const m = new Three.Matrix4()
  const q = new Three.Quaternion().setFromEuler(new Three.Euler(rx, ry, rz, 'YXZ'))
  m.compose(
    new Three.Vector3(px, py, pz),
    q,
    new Three.Vector3(sx, sy, sz),
  )
  return m
}

function toThree(p: Vec3): Vec3 {
  return [p[0], p[2], -p[1]]
}

function pushColoredFaceQuad(
  builder: MergedBuilder,
  face: Face,
  hx: number,
  hy: number,
  u0: number,
  u1: number,
  z0: number,
  z1: number,
  rgb: [number, number, number],
  outwardOffset = 0,
): void {
  if (u1 - u0 <= 0.004 || z1 - z0 <= 0.004) return
  let v0: Vec3
  let v1: Vec3
  let v2: Vec3
  let v3: Vec3

  switch (face) {
    case 'right': {
      const x = hx + outwardOffset
      v0 = [x, z0, -u0]
      v1 = [x, z0, -u1]
      v2 = [x, z1, -u1]
      v3 = [x, z1, -u0]
      break
    }
    case 'left': {
      const x = -hx - outwardOffset
      v0 = [x, z0, -u1]
      v1 = [x, z0, -u0]
      v2 = [x, z1, -u0]
      v3 = [x, z1, -u1]
      break
    }
    case 'front': {
      const z = -hy - outwardOffset
      v0 = [u0, z0, z]
      v1 = [u1, z0, z]
      v2 = [u1, z1, z]
      v3 = [u0, z1, z]
      break
    }
    case 'back': {
      const z = hy + outwardOffset
      v0 = [u1, z0, z]
      v1 = [u0, z0, z]
      v2 = [u0, z1, z]
      v3 = [u1, z1, z]
      break
    }
  }

  const pts = [v0, v1, v2, v0, v2, v3]
  for (const p of pts) {
    builder.positions.push(p[0], p[1], p[2])
    builder.colors.push(rgb[0], rgb[1], rgb[2])
  }
}

/** Finds the bus's open right-front boarding door (right opening with bottom < 0.3). */
export function findBusDoorOpening(vehicle: Vehicle): Opening | null {
  if (vehicle.id !== 'bus') return null
  return (
    vehicle.openings.find((o) => o.face === 'right' && o.bottom < 0.3) ?? null
  )
}

export interface BusRowGroup {
  y: number
  leftGroup: Seat[]
  rightGroup: Seat[]
  aisleLeftX: number
  aisleRightX: number
}

export interface BusAisleLayout {
  rows: BusRowGroup[]
  backBenchSeats: Seat[]
  driver: Seat | null
  aisleCenterX: number
  aisleWidth: number
  minSeatSpacingX: number
}

/**
 * Derives bus row bench groups (e.g. 3 + 2 or 2 + 3), back bench seats (labels
 * starting with "Back bench"), and the real aisle centre purely from gaps
 * between seat x values — never from seat ids or a hardcoded side.
 */
export function analyzeBusLayout(vehicle: Vehicle): BusAisleLayout {
  const driver = vehicle.seats.find((s) => s.isDriver) ?? null
  const backBenchSeats = vehicle.seats
    .filter((s) => !s.isDriver && s.label.startsWith('Back bench'))
    .sort((a, b) => a.x - b.x)

  const regular = vehicle.seats.filter(
    (s) => !s.isDriver && !s.label.startsWith('Back bench'),
  )
  const byY = new Map<number, Seat[]>()
  for (const s of regular) {
    const key = Math.round(s.y * 100)
    const list = byY.get(key)
    if (list) list.push(s)
    else byY.set(key, [s])
  }

  const rows: BusRowGroup[] = []
  let aisleLeftSum = 0
  let aisleRightSum = 0
  let aisleCount = 0
  let minSeatSpacingX = Infinity

  const sortedRowLists = [...byY.values()].sort((a, b) => b[0].y - a[0].y)
  for (const list of sortedRowLists) {
    const sorted = [...list].sort((a, b) => a.x - b.x)
    let splitIdx = -1
    let maxGap = 0
    for (let i = 0; i + 1 < sorted.length; i++) {
      const gap = sorted[i + 1].x - sorted[i].x
      if (gap > maxGap) {
        maxGap = gap
        splitIdx = i
      }
    }

    // Track tightest intra-bench spacing so cushions/shoulders stay cleanly narrower
    for (let i = 0; i + 1 < sorted.length; i++) {
      if (i === splitIdx && maxGap >= 0.55) continue
      const gap = sorted[i + 1].x - sorted[i].x
      if (gap < minSeatSpacingX) minSeatSpacingX = gap
    }

    if (splitIdx >= 0 && maxGap >= 0.55) {
      const leftGroup = sorted.slice(0, splitIdx + 1)
      const rightGroup = sorted.slice(splitIdx + 1)
      const aisleLeftX = leftGroup[leftGroup.length - 1].x
      const aisleRightX = rightGroup[0].x
      aisleLeftSum += aisleLeftX
      aisleRightSum += aisleRightX
      aisleCount++
      rows.push({
        y: sorted[0].y,
        leftGroup,
        rightGroup,
        aisleLeftX,
        aisleRightX,
      })
    } else {
      rows.push({
        y: sorted[0].y,
        leftGroup: sorted,
        rightGroup: [],
        aisleLeftX: 0,
        aisleRightX: 0,
      })
    }
  }

  for (let i = 0; i + 1 < backBenchSeats.length; i++) {
    const gap = backBenchSeats[i + 1].x - backBenchSeats[i].x
    if (gap < minSeatSpacingX) minSeatSpacingX = gap
  }

  const aisleLeftAvg = aisleCount > 0 ? aisleLeftSum / aisleCount : -0.2
  const aisleRightAvg = aisleCount > 0 ? aisleRightSum / aisleCount : 0.2
  const aisleCenterX = (aisleLeftAvg + aisleRightAvg) * 0.5
  const aisleClear = Math.max(0.32, aisleRightAvg - aisleLeftAvg - 0.38)

  return {
    rows,
    backBenchSeats,
    driver,
    aisleCenterX,
    aisleWidth: aisleClear,
    minSeatSpacingX: Number.isFinite(minSeatSpacingX) ? minSeatSpacingX : 0.45,
  }
}

/**
 * Builds the contoured seated person geometry (rounded head, neck, shoulders,
 * torso, upper arms, thighs/lap, bent knees, shins, feet) seated on a 0.42 m
 * cushion with feet resting cleanly on y = 0.
 * Total shoulder/arm width is ~0.33 m (<= 0.37 m) so neighbours 0.385 m apart never overlap.
 */
export function buildSeatedPersonGeometry(
  Three: typeof THREE,
  inflate = 0,
): THREE.BufferGeometry {
  const b = createMergedBuilder()
  const white: [number, number, number] = [1, 1, 1]
  const shadeMin = inflate > 0 ? 1.0 : 0.84

  const add = (
    geom: THREE.BufferGeometry,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) => {
    appendGeometry(
      b,
      geom,
      makeTransform(Three, px, py, pz, rx, ry, rz, sx, sy, sz),
      white,
      shadeMin,
    )
    geom.dispose()
  }

  // Head (center at y = 1.09, z = 0.05)
  add(new Three.SphereGeometry(0.102 + inflate, 14, 10), 0, 1.09, 0.05)

  // Neck
  add(
    new Three.CylinderGeometry(0.042 + inflate * 0.7, 0.048 + inflate * 0.7, 0.09, 10),
    0,
    0.96,
    0.055,
  )

  // Rounded shoulder yoke (~0.26 m wide)
  add(
    new Three.CapsuleGeometry(0.062 + inflate, 0.135, 6, 10),
    0,
    0.87,
    0.065,
    0,
    0,
    Math.PI / 2,
    1,
    1,
    0.9,
  )

  // Contoured torso (slight recline matching backrest, seated cleanly on cushion y = 0.42)
  add(
    new Three.CylinderGeometry(0.104 + inflate, 0.096 + inflate, 0.39, 12),
    0,
    0.68,
    0.055,
    -0.1,
    0,
    0,
    1.08,
    1,
    0.72,
  )

  // Seated hips / pelvis resting on cushion top (y = 0.42)
  add(
    new Three.CapsuleGeometry(0.062 + inflate, 0.105, 5, 10),
    0,
    0.485,
    0.03,
    0,
    0,
    Math.PI / 2,
    1,
    0.95,
    1.12,
  )

  // Upper arms & forearms tucked neatly (~0.33 m total span -> zero overlap at 0.385 m spacing)
  for (const side of [-1, 1]) {
    add(
      new Three.CapsuleGeometry(0.034 + inflate * 0.75, 0.17, 5, 8),
      side * 0.13,
      0.73,
      0.03,
      0.24,
      0,
      side * 0.06,
    )
    add(
      new Three.CapsuleGeometry(0.031 + inflate * 0.75, 0.14, 5, 8),
      side * 0.108,
      0.58,
      -0.06,
      1.25,
      0,
      -side * 0.16,
    )
  }

  // Two rounded thighs (lap) extending forward from hips to knees
  for (const side of [-1, 1]) {
    add(
      new Three.CapsuleGeometry(0.052 + inflate * 0.85, 0.21, 5, 8),
      side * 0.062,
      0.485,
      -0.095,
      Math.PI / 2 - 0.05,
      0,
      0,
    )
  }

  // Bent lower legs (shins) descending cleanly to feet resting on the floor (y >= 0.01)
  for (const side of [-1, 1]) {
    add(
      new Three.CapsuleGeometry(0.042 + inflate * 0.8, 0.3, 5, 8),
      side * 0.062,
      0.26,
      -0.23,
      -0.14,
      0,
      0,
    )
    add(
      new Three.BoxGeometry(0.07 + inflate * 1.3, 0.055 + inflate, 0.135 + inflate * 1.3),
      side * 0.062,
      0.03 + inflate * 0.4,
      -0.285,
    )
  }

  return finalizeMergedGeometry(Three, b)
}

function createRoundedBackrestGeometry(
  Three: typeof THREE,
  width: number,
  height: number,
  depth: number,
  cornerRadius: number,
): THREE.BufferGeometry {
  const hw = width / 2
  const r = Math.min(cornerRadius, hw * 0.48, height * 0.35)
  const shape = new Three.Shape()
  shape.moveTo(-hw, 0)
  shape.lineTo(hw, 0)
  shape.lineTo(hw, height - r)
  shape.quadraticCurveTo(hw, height, hw - r, height)
  shape.lineTo(-hw + r, height)
  shape.quadraticCurveTo(-hw, height, -hw, height - r)
  shape.closePath()

  const geom = new Three.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 6,
  })
  geom.translate(0, 0, -depth / 2)
  geom.computeVertexNormals()
  return geom
}

function appendIndividualSeat(
  Three: typeof THREE,
  builder: MergedBuilder,
  seatMatrix: THREE.Matrix4,
  options: {
    cushionW: number
    backW: number
    backH: number
    includeLegs: boolean
    aisleHandleSide: -1 | 0 | 1
    upholsteryRgb: [number, number, number]
    headrestRgb: [number, number, number]
    metalDarkRgb: [number, number, number]
    metalRailRgb: [number, number, number]
  },
): void {
  const {
    cushionW,
    backW,
    backH,
    includeLegs,
    aisleHandleSide,
    upholsteryRgb,
    headrestRgb,
    metalDarkRgb,
    metalRailRgb,
  } = options

  const localMat = new Three.Matrix4()
  const addPart = (
    geom: THREE.BufferGeometry,
    px: number,
    py: number,
    pz: number,
    rgb: [number, number, number],
    shade: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    localMat.multiplyMatrices(
      seatMatrix,
      makeTransform(Three, px, py, pz, rx, ry, rz),
    )
    appendGeometry(builder, geom, localMat, rgb, shade)
    geom.dispose()
  }

  // Rounded cushion (top at y = 0.42, bottom at y = 0.32)
  addPart(new Three.BoxGeometry(cushionW, 0.1, 0.34), 0, 0.37, 0.01, upholsteryRgb, 0.72)
  addPart(
    new Three.CylinderGeometry(0.05, 0.05, cushionW, 10),
    0,
    0.37,
    -0.16,
    upholsteryRgb,
    0.72,
    0,
    0,
    Math.PI / 2,
  )

  // Tall slightly reclined backrest with rounded top corners
  const recline = 0.18
  addPart(
    createRoundedBackrestGeometry(Three, backW, backH, 0.075, 0.075),
    0,
    0.39,
    0.16,
    upholsteryRgb,
    0.72,
    recline,
  )

  // Separate headrest pad
  const topY = 0.39 + (backH - 0.06) * Math.cos(recline)
  const topZ = 0.16 + (backH - 0.06) * Math.sin(recline) - 0.014
  addPart(
    createRoundedBackrestGeometry(Three, backW * 0.78, 0.15, 0.06, 0.05),
    0,
    topY - 0.085,
    topZ,
    headrestRgb,
    0.72,
    recline,
  )

  if (includeLegs) {
    const legX = cushionW * 0.38
    for (const sx of [-1, 1]) {
      for (const sz of [-0.11, 0.12]) {
        addPart(
          new Three.CylinderGeometry(0.013, 0.013, 0.32, 6),
          sx * legX,
          0.16,
          sz,
          metalDarkRgb,
          0.75,
        )
      }
      addPart(
        new Three.BoxGeometry(0.022, 0.024, 0.28),
        sx * legX,
        0.31,
        0.01,
        metalDarkRgb,
        0.75,
      )
    }
  }

  // Aisle-side top-corner metal grab handle
  if (aisleHandleSide !== 0) {
    const hx = aisleHandleSide * (backW / 2 + 0.014)
    const hyTop = 0.39 + backH * Math.cos(recline) + 0.018
    const hzTop = 0.16 + backH * Math.sin(recline)
    addPart(
      new Three.CylinderGeometry(0.011, 0.011, 0.125, 6),
      hx,
      hyTop - 0.058,
      hzTop,
      metalRailRgb,
      0.78,
      recline,
    )
    addPart(
      new Three.BoxGeometry(0.075, 0.02, 0.02),
      aisleHandleSide * (backW / 2 - 0.02),
      hyTop,
      hzTop,
      metalRailRgb,
      0.78,
    )
  }
}

export interface SeatRowMeshSpec {
  /** Representative Three.js Z coordinate for front/back row fading. */
  z: number
  /** Representative Three.js X coordinate (used for jeepney side benches). */
  x: number
  /** Axis used to determine whether this row sits between camera and active seat. */
  fadeAxis: 'z' | 'x'
  geometry: THREE.BufferGeometry
}

export interface OverheadRailSpec {
  /** Horizontal X position in Three.js space so near rails can hide in "My seat". */
  x: number
  geometry: THREE.BufferGeometry
}

export interface VehicleInteriorBuild {
  /** Per-row seat meshes so intervening rows can fade to ~25% opacity in "My seat". */
  seatRows: SeatRowMeshSpec[]
  /** Static non-seat fittings (dashboard, wheel, gear lever, engine cover, door pole, rear step). */
  fittingsGeom: THREE.BufferGeometry
  /** Separate overhead grab rails so rails in front of a passenger can hide in "My seat". */
  overheadRails: OverheadRailSpec[]
}

/**
 * Builds per-row seat meshes (upholstery + legs/bench frame), vehicle fittings,
 * and separate overhead grab rails. All seat geometry sits on y = 0 and stays
 * strictly inside the cabin bounds.
 */
export function buildVehicleInterior(
  Three: typeof THREE,
  vehicle: Vehicle,
  palette: CabinPalette,
): VehicleInteriorBuild {
  const seatRows: SeatRowMeshSpec[] = []
  const fittings = createMergedBuilder()
  const overheadRails: OverheadRailSpec[] = []

  const uphRgb = hexToLinearRgb(vehicleUpholsteryColor(vehicle.id, palette))
  const headRgb = hexToLinearRgb(
    vehicle.id === 'bus' || vehicle.id === 'jeepney'
      ? palette.headrestRed
      : palette.headrestGrey,
  )
  const seamRgb = hexToLinearRgb(palette.seamRed)
  const metalDarkRgb = hexToLinearRgb(palette.metalDark)
  const metalRailRgb = hexToLinearRgb(palette.metalRail)
  const dashRgb = hexToLinearRgb(palette.dashboard)
  const yellowRgb = hexToLinearRgb(palette.grabYellow)

  const addWorld = (
    builder: MergedBuilder,
    geom: THREE.BufferGeometry,
    px: number,
    py: number,
    pz: number,
    rgb: [number, number, number],
    shade = 0.75,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    appendGeometry(
      builder,
      geom,
      makeTransform(Three, px, py, pz, rx, ry, rz),
      rgb,
      shade,
    )
    geom.dispose()
  }

  const seatMat = (seat: Seat) =>
    makeTransform(Three, seat.x, 0, -seat.y, 0, -seat.facing * DEG2RAD, 0)

  if (vehicle.id === 'bus') {
    const layout = analyzeBusLayout(vehicle)
    // Seats are 0.385 m apart: keep cushion <= 0.365 m and backrest <= 0.345 m (zero overlap)
    const cushionW = Math.min(0.365, layout.minSeatSpacingX - 0.02)
    const backW = Math.min(0.345, cushionW - 0.02)

    // Driver seat (its own row)
    if (layout.driver) {
      const b = createMergedBuilder()
      appendIndividualSeat(Three, b, seatMat(layout.driver), {
        cushionW: 0.4,
        backW: 0.39,
        backH: 0.64,
        includeLegs: true,
        aisleHandleSide: 0,
        upholsteryRgb: uphRgb,
        headrestRgb: headRgb,
        metalDarkRgb,
        metalRailRgb,
      })
      seatRows.push({
        z: -layout.driver.y,
        x: layout.driver.x,
        fadeAxis: 'z',
        geometry: finalizeMergedGeometry(Three, b),
      })
    }

    // Regular passenger rows (3 + 2 or 2 + 3 derived purely from x gaps)
    for (const row of layout.rows) {
      const b = createMergedBuilder()
      const groups: Array<{ seats: Seat[]; aisleSide: -1 | 1 }> = [
        { seats: row.leftGroup, aisleSide: 1 },
        { seats: row.rightGroup, aisleSide: -1 },
      ]

      for (const { seats, aisleSide } of groups) {
        if (seats.length === 0) continue
        const minX = seats[0].x
        const maxX = seats[seats.length - 1].x
        const midX = (minX + maxX) * 0.5
        const frameW = maxX - minX + cushionW - 0.04

        // Shared bench frame bar for all seats in this side group (3-seat or 2-seat)
        addWorld(
          b,
          new Three.BoxGeometry(frameW, 0.032, 0.27),
          midX,
          0.305,
          -row.y - 0.01,
          metalDarkRgb,
        )
        const legXs =
          seats.length >= 3
            ? [minX - 0.11, midX, maxX + 0.11]
            : [minX - 0.11, maxX + 0.11]
        for (const lx of legXs) {
          for (const lz of [-0.105, 0.105]) {
            addWorld(
              b,
              new Three.CylinderGeometry(0.014, 0.014, 0.3, 6),
              lx,
              0.15,
              -row.y + lz,
              metalDarkRgb,
            )
          }
        }

        for (let idx = 0; idx < seats.length; idx++) {
          const seat = seats[idx]
          const isAisleSeat =
            (aisleSide === 1 && idx === seats.length - 1) ||
            (aisleSide === -1 && idx === 0)

          appendIndividualSeat(Three, b, seatMat(seat), {
            cushionW,
            backW,
            backH: 0.66,
            includeLegs: false,
            aisleHandleSide: isAisleSeat ? aisleSide : 0,
            upholsteryRgb: uphRgb,
            headrestRgb: headRgb,
            metalDarkRgb,
            metalRailRgb,
          })
        }
      }

      seatRows.push({
        z: -row.y,
        x: 0,
        fadeAxis: 'z',
        geometry: finalizeMergedGeometry(Three, b),
      })
    }

    // Back bench: one continuous wall-to-wall bench for six with stitched seams between places
    if (layout.backBenchSeats.length > 0) {
      const b = createMergedBuilder()
      const backRowY = layout.backBenchSeats[0].y
      const zThree = -backRowY
      const benchW = vehicle.width - 0.06 // 2.34 m (wall to wall, 0.03 m clearance per side)
      const recline = 0.18
      const backH = 0.66

      // Continuous cushion & rounded front roll
      addWorld(b, new Three.BoxGeometry(benchW, 0.1, 0.34), 0, 0.37, zThree + 0.01, uphRgb, 0.72)
      addWorld(
        b,
        new Three.CylinderGeometry(0.05, 0.05, benchW, 10),
        0,
        0.37,
        zThree - 0.16,
        uphRgb,
        0.72,
        0,
        0,
        Math.PI / 2,
      )
      // Continuous tall reclined backrest wall to wall
      addWorld(
        b,
        createRoundedBackrestGeometry(Three, benchW, backH, 0.075, 0.08),
        0,
        0.39,
        zThree + 0.16,
        uphRgb,
        0.72,
        recline,
      )

      // Six headrest pads + stitched seams between adjacent places
      const topY = 0.39 + (backH - 0.06) * Math.cos(recline)
      const topZ = zThree + 0.16 + (backH - 0.06) * Math.sin(recline) - 0.014
      for (const s of layout.backBenchSeats) {
        addWorld(
          b,
          createRoundedBackrestGeometry(Three, 0.28, 0.15, 0.06, 0.045),
          s.x,
          topY - 0.085,
          topZ,
          headRgb,
          0.72,
          recline,
        )
      }
      for (let i = 0; i + 1 < layout.backBenchSeats.length; i++) {
        const seamX = (layout.backBenchSeats[i].x + layout.backBenchSeats[i + 1].x) * 0.5
        // Stitched seam across cushion top & front bullnose
        addWorld(
          b,
          new Three.BoxGeometry(0.012, 0.106, 0.35),
          seamX,
          0.372,
          zThree + 0.01,
          seamRgb,
          0.85,
        )
        addWorld(
          b,
          new Three.CylinderGeometry(0.053, 0.053, 0.012, 8),
          seamX,
          0.37,
          zThree - 0.16,
          seamRgb,
          0.85,
          0,
          0,
          Math.PI / 2,
        )
        // Stitched seam up the continuous backrest
        addWorld(
          b,
          new Three.BoxGeometry(0.012, backH - 0.04, 0.084),
          seamX,
          0.39 + (backH * 0.48) * Math.cos(recline),
          zThree + 0.16 + (backH * 0.48) * Math.sin(recline),
          seamRgb,
          0.85,
          recline,
        )
      }

      // Continuous under-bench metal frame & slim legs to floor y = 0
      addWorld(b, new Three.BoxGeometry(benchW - 0.08, 0.032, 0.27), 0, 0.305, zThree - 0.01, metalDarkRgb)
      for (const lx of [-1.05, -0.35, 0.35, 1.05]) {
        for (const lz of [-0.105, 0.105]) {
          addWorld(b, new Three.CylinderGeometry(0.014, 0.014, 0.3, 6), lx, 0.15, zThree + lz, metalDarkRgb)
        }
      }

      seatRows.push({
        z: zThree,
        x: 0,
        fadeAxis: 'z',
        geometry: finalizeMergedGeometry(Three, b),
      })
    }

    // Two overhead grab rails following the REAL aisle (right of centre!) — separate meshes so
    // any rail passing in front of a passenger can hide in "My seat" mode.
    const railLen = 8.4
    const railHalfGap = Math.max(0.15, Math.min(0.22, layout.aisleWidth * 0.48))
    for (const railX of [layout.aisleCenterX - railHalfGap, layout.aisleCenterX + railHalfGap]) {
      const rb = createMergedBuilder()
      addWorld(
        rb,
        new Three.CylinderGeometry(0.013, 0.013, railLen, 6),
        railX,
        1.91,
        0.05,
        metalRailRgb,
        0.8,
        Math.PI / 2,
      )
      for (const bz of [-3.9, -1.9, 0.1, 2.1, 4.1]) {
        addWorld(
          rb,
          new Three.CylinderGeometry(0.008, 0.008, 0.09, 6),
          railX,
          1.955,
          bz,
          metalDarkRgb,
        )
      }
      overheadRails.push({
        x: railX,
        geometry: finalizeMergedGeometry(Three, rb),
      })
    }

    // Driver dashboard, large steering wheel, gear lever, and engine cover (kept clear of real aisle)
    addWorld(fittings, new Three.BoxGeometry(1.42, 0.26, 0.28), -0.42, 0.61, -5.52, dashRgb)
    addWorld(fittings, new Three.TorusGeometry(0.21, 0.022, 8, 20), -0.9, 0.86, -5.38, dashRgb, 0.78, 0.65)
    addWorld(fittings, new Three.CylinderGeometry(0.024, 0.028, 0.56, 8), -0.9, 0.56, -5.48, metalDarkRgb, 0.76, 0.42)
    addWorld(fittings, new Three.CylinderGeometry(0.012, 0.014, 0.68, 6), -0.58, 0.34, -5.26, metalRailRgb, 0.78, -0.12)
    addWorld(fittings, new Three.SphereGeometry(0.032, 8, 6), -0.58, 0.69, -5.22, dashRgb)
    addWorld(fittings, new Three.BoxGeometry(0.56, 0.46, 0.86), -0.26, 0.23, -5.14, dashRgb)

    // Front-right boarding door: vertical yellow grab pole
    const door = findBusDoorOpening(vehicle)
    if (door) {
      const poleZ = -(door.from + 0.08)
      addWorld(fittings, new Three.CylinderGeometry(0.02, 0.02, 1.88, 8), 0.84, 0.94, poleZ, yellowRgb, 0.85)
      addWorld(
        fittings,
        new Three.CylinderGeometry(0.014, 0.014, 0.34, 6),
        1.01,
        0.92,
        poleZ,
        yellowRgb,
        0.85,
        0,
        0,
        Math.PI / 2,
      )
    }
  } else if (vehicle.id === 'jeepney') {
    // Front cab bench
    const frontSeats = vehicle.seats.filter((s) => s.facing === 0)
    if (frontSeats.length > 0) {
      const b = createMergedBuilder()
      const fy = frontSeats[0].y
      const frontW = 1.48
      addWorld(b, new Three.BoxGeometry(frontW, 0.1, 0.34), 0, 0.37, -fy + 0.01, uphRgb, 0.72)
      addWorld(b, new Three.CylinderGeometry(0.05, 0.05, frontW, 10), 0, 0.37, -fy - 0.16, uphRgb, 0.72, 0, 0, Math.PI / 2)
      addWorld(b, createRoundedBackrestGeometry(Three, frontW, 0.56, 0.08, 0.07), 0, 0.39, -fy + 0.16, uphRgb, 0.72, 0.14)
      for (const lx of [-0.66, 0, 0.66]) {
        for (const lz of [-0.1, 0.1]) {
          addWorld(b, new Three.CylinderGeometry(0.014, 0.014, 0.32, 6), lx, 0.16, -fy + lz, metalDarkRgb)
        }
      }
      seatRows.push({
        z: -fy,
        x: 0,
        fadeAxis: 'z',
        geometry: finalizeMergedGeometry(Three, b),
      })

      addWorld(fittings, new Three.BoxGeometry(1.56, 0.22, 0.22), 0, 0.65, -2.36, dashRgb)
      addWorld(fittings, new Three.TorusGeometry(0.17, 0.02, 8, 18), -0.52, 0.84, -2.2, dashRgb, 0.78, 0.52)
      addWorld(fittings, new Three.CylinderGeometry(0.02, 0.022, 0.42, 6), -0.52, 0.66, -2.3, metalDarkRgb, 0.76, 0.55)
    }

    // Two long red-vinyl side benches + separate ceiling grab rails
    const benchSeats = vehicle.seats.filter((s) => s.facing !== 0)
    if (benchSeats.length > 0) {
      const minY = Math.min(...benchSeats.map((s) => s.y))
      const maxY = Math.max(...benchSeats.map((s) => s.y))
      const benchLen = maxY - minY + 0.42
      const midZ = -((minY + maxY) * 0.5)

      for (const side of [-1, 1]) {
        const b = createMergedBuilder()
        const seatX = side * 0.64
        const innerEdgeX = side * 0.48
        const backX = side * 0.83

        addWorld(b, new Three.BoxGeometry(0.32, 0.1, benchLen), seatX, 0.37, midZ, uphRgb, 0.72)
        addWorld(b, new Three.CylinderGeometry(0.05, 0.05, benchLen, 10), innerEdgeX, 0.37, midZ, uphRgb, 0.72, Math.PI / 2)
        addWorld(b, new Three.BoxGeometry(0.075, 0.44, benchLen), backX, 0.64, midZ, headRgb, 0.72)
        addWorld(b, new Three.BoxGeometry(0.28, 0.03, benchLen - 0.08), seatX, 0.305, midZ, metalDarkRgb)
        for (let k = 0; k < 5; k++) {
          const lz = midZ - benchLen / 2 + 0.16 + (k / 4) * (benchLen - 0.32)
          addWorld(b, new Three.CylinderGeometry(0.014, 0.014, 0.3, 6), innerEdgeX + side * 0.04, 0.15, lz, metalDarkRgb)
          addWorld(b, new Three.CylinderGeometry(0.014, 0.014, 0.3, 6), backX - side * 0.04, 0.15, lz, metalDarkRgb)
        }
        seatRows.push({
          z: midZ,
          x: seatX,
          fadeAxis: 'x',
          geometry: finalizeMergedGeometry(Three, b),
        })

        // Ceiling grab rail on each side (separate mesh so near rail hides in "My seat")
        const rb = createMergedBuilder()
        const railX = side * 0.42
        addWorld(rb, new Three.CylinderGeometry(0.014, 0.014, benchLen, 8), railX, 1.56, midZ, metalRailRgb, 0.8, Math.PI / 2)
        for (let k = 0; k < 4; k++) {
          const bz = midZ - benchLen / 2 + 0.25 + (k / 3) * (benchLen - 0.5)
          addWorld(rb, new Three.CylinderGeometry(0.008, 0.008, 0.09, 6), railX, 1.605, bz, metalDarkRgb)
        }
        overheadRails.push({
          x: railX,
          geometry: finalizeMergedGeometry(Three, rb),
        })

        addWorld(fittings, new Three.CylinderGeometry(0.016, 0.016, 1.35, 8), side * 0.72, 0.84, 2.44, metalRailRgb)
      }
    }

    // Open rear entrance threshold step
    addWorld(fittings, new Three.BoxGeometry(1.36, 0.05, 0.22), 0, 0.025, 2.38, metalDarkRgb)
  } else {
    // Car & Van: per-row individual contoured seats in quiet grey upholstery
    const isCar = vehicle.id === 'car'
    const cushionW = isCar ? 0.365 : 0.37
    const backW = isCar ? 0.355 : 0.36
    const backH = isCar ? 0.56 : 0.62

    const byY = new Map<number, Seat[]>()
    for (const s of vehicle.seats) {
      const key = Math.round(s.y * 100)
      const list = byY.get(key)
      if (list) list.push(s)
      else byY.set(key, [s])
    }

    for (const rowSeats of byY.values()) {
      const b = createMergedBuilder()
      for (const seat of rowSeats) {
        appendIndividualSeat(Three, b, seatMat(seat), {
          cushionW,
          backW,
          backH,
          includeLegs: true,
          aisleHandleSide: 0,
          upholsteryRgb: uphRgb,
          headrestRgb: headRgb,
          metalDarkRgb,
          metalRailRgb,
        })
      }
      seatRows.push({
        z: -rowSeats[0].y,
        x: 0,
        fadeAxis: 'z',
        geometry: finalizeMergedGeometry(Three, b),
      })
    }

    const driver = vehicle.seats.find((s) => s.isDriver)
    const frontZ = -vehicle.length / 2
    addWorld(fittings, new Three.BoxGeometry(vehicle.width - 0.16, 0.22, 0.22), 0, 0.6, frontZ + 0.14, dashRgb)
    if (driver) {
      addWorld(fittings, new Three.TorusGeometry(0.15, 0.018, 8, 16), driver.x, 0.78, -driver.y - 0.32, dashRgb, 0.78, 0.48)
      addWorld(fittings, new Three.CylinderGeometry(0.018, 0.02, 0.32, 6), driver.x, 0.66, -driver.y - 0.42, metalDarkRgb, 0.76, 0.55)
    }
  }

  return {
    seatRows,
    fittingsGeom: finalizeMergedGeometry(Three, fittings),
    overheadRails,
  }
}

export interface ShellBuildResult {
  floorGroup: THREE.Group
  frameGroup: THREE.Group
  farWallByFace: Record<Face, THREE.Mesh | null>
  farSkyByFace: Record<Face, THREE.Mesh | null>
  farWindowLinesByFace: Record<Face, THREE.LineSegments | null>
  farDividerLinesByFace: Record<Face, THREE.LineSegments | null>
  outerOutlineByFace: Record<Face, THREE.LineSegments | null>
  skyMat: THREE.MeshBasicMaterial
}

/**
 * Builds the cabin floor (following the real bus aisle!), per-face painted far walls,
 * per-face far sky window panes (soft sky by day, dark blue at night), per-face far
 * window frames & sliding-window dividers, and per-face outer wall outlines so near
 * walls stay completely invisible in "My seat" and clean outer outlines in "Whole".
 */
export function buildCabinShell(
  Three: typeof THREE,
  vehicle: Vehicle,
  palette: CabinPalette,
): ShellBuildResult {
  const floorGroup = new Three.Group()
  const frameGroup = new Three.Group()
  const hx = vehicle.width / 2
  const hy = vehicle.length / 2
  const h = vehicle.height

  const floorRgb = hexToLinearRgb(palette.floor)
  const aisleRgb = hexToLinearRgb(palette.aisle)
  const ribRgb = hexToLinearRgb(palette.aisleRib)
  const dashRgb = hexToLinearRgb(palette.dashboard)
  const yellowRgb = hexToLinearRgb(palette.grabYellow)
  const bodyRgb = hexToLinearRgb(palette.bodyPaint)
  const stripeRgb = hexToLinearRgb(palette.stripeRed)
  const metalRailRgb = hexToLinearRgb(palette.metalRail)
  const metalDarkRgb = hexToLinearRgb(palette.metalDark)

  const addMerged = (
    builder: MergedBuilder,
    geom: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
    rgb: [number, number, number],
    shade: number,
  ) => {
    appendGeometry(builder, geom, matrix, rgb, shade)
    geom.dispose()
  }

  // 1. Merged floor (1 draw call): slab + real-aisle ribbed strip + bus door steps
  const floorBuilder = createMergedBuilder()
  const door = findBusDoorOpening(vehicle)

  if (vehicle.id === 'bus' && door) {
    const layout = analyzeBusLayout(vehicle)
    const doorMinZ = -door.to
    const doorMaxZ = -door.from
    const wellMinX = 0.78

    const leftW = wellMinX - -hx
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(leftW, 0.04, vehicle.length),
      makeTransform(Three, -hx + leftW / 2, -0.02, 0),
      floorRgb,
      0.92,
    )
    const rightW = hx - wellMinX
    const backLen = hy - doorMaxZ
    if (backLen > 0.01) {
      addMerged(
        floorBuilder,
        new Three.BoxGeometry(rightW, 0.04, backLen),
        makeTransform(Three, wellMinX + rightW / 2, -0.02, doorMaxZ + backLen / 2),
        floorRgb,
        0.92,
      )
    }
    const frontLen = doorMinZ - -hy
    if (frontLen > 0.01) {
      addMerged(
        floorBuilder,
        new Three.BoxGeometry(rightW, 0.04, frontLen),
        makeTransform(Three, wellMinX + rightW / 2, -0.02, -hy + frontLen / 2),
        floorRgb,
        0.92,
      )
    }

    // Two descending steps inside front-right open doorway
    const stepLen = doorMaxZ - doorMinZ
    const stepMidZ = (doorMinZ + doorMaxZ) / 2
    const step1W = rightW * 0.52
    const step2W = rightW * 0.48
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(step1W, 0.04, stepLen),
      makeTransform(Three, wellMinX + step1W / 2, -0.14, stepMidZ),
      dashRgb,
      0.85,
    )
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(0.03, 0.01, stepLen),
      makeTransform(Three, wellMinX - 0.015, 0.005, stepMidZ),
      yellowRgb,
      0.95,
    )
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(0.03, 0.01, stepLen),
      makeTransform(Three, wellMinX + step1W - 0.015, -0.115, stepMidZ),
      yellowRgb,
      0.95,
    )
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(step2W, 0.04, stepLen),
      makeTransform(Three, wellMinX + step1W + step2W / 2, -0.28, stepMidZ),
      dashRgb,
      0.82,
    )
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(0.03, 0.01, stepLen),
      makeTransform(Three, hx - 0.015, -0.255, stepMidZ),
      yellowRgb,
      0.95,
    )

    // Darker aisle strip with ribs following the REAL aisle (right of centre!)
    const aisleLen = 8.9
    const aisleW = Math.max(0.34, Math.min(0.44, layout.aisleWidth))
    const ax = layout.aisleCenterX
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(aisleW, 0.006, aisleLen),
      makeTransform(Three, ax, 0.003, -0.15),
      aisleRgb,
      0.95,
    )
    const ribOffsets = [-0.36, -0.12, 0.12, 0.36].map((f) => f * aisleW)
    for (const ro of ribOffsets) {
      addMerged(
        floorBuilder,
        new Three.BoxGeometry(0.022, 0.006, aisleLen - 0.08),
        makeTransform(Three, ax + ro, 0.007, -0.15),
        ribRgb,
        0.95,
      )
    }
  } else {
    addMerged(
      floorBuilder,
      new Three.BoxGeometry(vehicle.width, 0.04, vehicle.length),
      makeTransform(Three, 0, -0.02, 0),
      floorRgb,
      0.92,
    )
    if (vehicle.id === 'jeepney') {
      addMerged(
        floorBuilder,
        new Three.BoxGeometry(0.56, 0.006, 3.65),
        makeTransform(Three, 0, 0.003, 0.55),
        aisleRgb,
        0.95,
      )
    }
  }

  const floorMesh = new Three.Mesh(
    finalizeMergedGeometry(Three, floorBuilder),
    new Three.MeshBasicMaterial({ vertexColors: true }),
  )
  floorMesh.renderOrder = 0
  floorGroup.add(floorMesh)

  // Always-visible ground floor perimeter + subtle front chevron (never cuts across faces)
  const chevronSpan = Math.min(0.28, vehicle.width * 0.18)
  const floorOutlinePts: number[] = [
    -hx, 0.005, -hy, hx, 0.005, -hy,
    hx, 0.005, -hy, hx, 0.005, hy,
    hx, 0.005, hy, -hx, 0.005, hy,
    -hx, 0.005, hy, -hx, 0.005, -hy,
    -chevronSpan, 0.006, -(hy + 0.08), 0, 0.006, -(hy + 0.28),
    chevronSpan, 0.006, -(hy + 0.08), 0, 0.006, -(hy + 0.28),
  ]
  const floorOutlineGeom = new Three.BufferGeometry()
  floorOutlineGeom.setAttribute('position', new Three.Float32BufferAttribute(floorOutlinePts, 3))
  const cabinOutlineMat = new Three.LineBasicMaterial({ color: palette.cabinOutline })
  const floorOutlineLines = new Three.LineSegments(floorOutlineGeom, cabinOutlineMat)
  floorOutlineLines.renderOrder = 4
  frameGroup.add(floorOutlineLines)

  // Per-face groups for walls, sky panes, window frames, dividers, and outer wall edges
  const farWallByFace: Record<Face, THREE.Mesh | null> = {
    left: null,
    right: null,
    front: null,
    back: null,
  }
  const farSkyByFace: Record<Face, THREE.Mesh | null> = {
    left: null,
    right: null,
    front: null,
    back: null,
  }
  const farWindowLinesByFace: Record<Face, THREE.LineSegments | null> = {
    left: null,
    right: null,
    front: null,
    back: null,
  }
  const farDividerLinesByFace: Record<Face, THREE.LineSegments | null> = {
    left: null,
    right: null,
    front: null,
    back: null,
  }
  const outerOutlineByFace: Record<Face, THREE.LineSegments | null> = {
    left: null,
    right: null,
    front: null,
    back: null,
  }

  const hasRedStripe = vehicle.id === 'bus' || vehicle.id === 'jeepney'
  const stripeBot = vehicle.id === 'bus' ? 0.42 : 0.44
  const stripeTop = vehicle.id === 'bus' ? 0.56 : 0.55
  const wallMat = new Three.MeshBasicMaterial({
    vertexColors: true,
    side: Three.DoubleSide,
  })
  const skyMat = new Three.MeshBasicMaterial({
    color: palette.skyDay,
    side: Three.DoubleSide,
  })
  const winFrameMat = new Three.LineBasicMaterial({ color: palette.windowFrame })
  const divLineMat = new Three.LineBasicMaterial({ color: palette.dividerLine })

  const faces: Face[] = ['left', 'right', 'front', 'back']
  for (const face of faces) {
    const halfSpan = face === 'left' || face === 'right' ? hy : hx
    const faceOpenings = vehicle.openings
      .filter((o) => o.face === face)
      .sort((a, b) => a.from - b.from)

    const wallBuilder = createMergedBuilder()
    const skyBuilder = createMergedBuilder()
    const winPts: number[] = []
    const divPts: number[] = []
    const whiteRgb: [number, number, number] = [1, 1, 1]

    const faceShade = face === 'front' || face === 'back' ? 0.94 : 1.0
    const wallBodyRgb: [number, number, number] = [
      bodyRgb[0] * faceShade,
      bodyRgb[1] * faceShade,
      bodyRgb[2] * faceShade,
    ]
    const wallStripeRgb: [number, number, number] = [
      stripeRgb[0] * faceShade,
      stripeRgb[1] * faceShade,
      stripeRgb[2] * faceShade,
    ]

    const addStripedPanel = (u0: number, u1: number, z0: number, z1: number) => {
      if (u1 - u0 <= 0.004 || z1 - z0 <= 0.004) return
      if (hasRedStripe && z0 < stripeTop && z1 > stripeBot) {
        const s0 = Math.max(z0, stripeBot)
        const s1 = Math.min(z1, stripeTop)
        if (s0 > z0) pushColoredFaceQuad(wallBuilder, face, hx, hy, u0, u1, z0, s0, wallBodyRgb)
        pushColoredFaceQuad(wallBuilder, face, hx, hy, u0, u1, s0, s1, wallStripeRgb)
        if (z1 > s1) pushColoredFaceQuad(wallBuilder, face, hx, hy, u0, u1, s1, z1, wallBodyRgb)
      } else {
        pushColoredFaceQuad(wallBuilder, face, hx, hy, u0, u1, z0, z1, wallBodyRgb)
      }
    }

    let cursor = -halfSpan
    for (const o of faceOpenings) {
      const from = Math.max(-halfSpan, Math.min(halfSpan, o.from))
      const to = Math.max(-halfSpan, Math.min(halfSpan, o.to))
      const bottom = Math.max(0, Math.min(h, o.bottom))
      const top = Math.max(0, Math.min(h, o.top))

      if (from > cursor) {
        addStripedPanel(cursor, from, 0, h)
      }
      if (bottom >= 0.25) {
        addStripedPanel(from, to, 0, bottom)
        // Soft sky pane behind far windows (skip open boarding doorways where bottom < 0.25)
        pushColoredFaceQuad(skyBuilder, face, hx, hy, from, to, bottom, top, whiteRgb, 0.012)
      }
      addStripedPanel(from, to, top, h)

      // Window opening frame lines (far walls only)
      const corners = openingCorners(o, vehicle)
      if (corners) {
        const t = corners.map(toThree)
        for (let i = 0; i < 4; i++) {
          const a = t[i]
          const b = t[(i + 1) % 4]
          winPts.push(a[0], a[1], a[2], b[0], b[1], b[2])
        }
      }

      // Bus side sliding-window middle divider
      if (
        vehicle.id === 'bus' &&
        (o.face === 'left' || o.face === 'right') &&
        o.bottom >= 0.3 &&
        o.to - o.from <= 0.9
      ) {
        const midAlong = (o.from + o.to) * 0.5
        const xPos = o.face === 'right' ? hx : -hx
        divPts.push(xPos, o.bottom, -midAlong, xPos, o.top, -midAlong)
      }

      cursor = Math.max(cursor, to)
    }
    if (cursor < halfSpan) {
      addStripedPanel(cursor, halfSpan, 0, h)
    }

    // Overhead luggage rack above far side windows ONLY (bus)
    if (vehicle.id === 'bus' && (face === 'left' || face === 'right')) {
      const side = face === 'right' ? 1 : -1
      const rackLen = 9.0
      const innerX = side * (hx - 0.26)
      addMerged(
        wallBuilder,
        new Three.CylinderGeometry(0.012, 0.012, rackLen, 6),
        makeTransform(Three, innerX, 1.82, 0.35, Math.PI / 2),
        metalRailRgb,
        0.82,
      )
      addMerged(
        wallBuilder,
        new Three.CylinderGeometry(0.008, 0.008, rackLen, 6),
        makeTransform(Three, side * (hx - 0.14), 1.82, 0.35, Math.PI / 2),
        metalRailRgb,
        0.82,
      )
      for (let k = 0; k < 7; k++) {
        const bz = -4.0 + (k / 6) * 8.6
        addMerged(
          wallBuilder,
          new Three.BoxGeometry(0.26, 0.014, 0.016),
          makeTransform(Three, side * (hx - 0.13), 1.815, bz),
          metalDarkRgb,
          0.8,
        )
      }
    }

    if (wallBuilder.positions.length > 0) {
      const mesh = new Three.Mesh(finalizeMergedGeometry(Three, wallBuilder), wallMat)
      mesh.renderOrder = 3
      frameGroup.add(mesh)
      farWallByFace[face] = mesh
    }

    if (skyBuilder.positions.length > 0) {
      const skyGeom = new Three.BufferGeometry()
      skyGeom.setAttribute(
        'position',
        new Three.Float32BufferAttribute(skyBuilder.positions, 3),
      )
      const skyMesh = new Three.Mesh(skyGeom, skyMat)
      skyMesh.renderOrder = 2
      frameGroup.add(skyMesh)
      farSkyByFace[face] = skyMesh
    }

    if (winPts.length > 0) {
      const winGeom = new Three.BufferGeometry()
      winGeom.setAttribute('position', new Three.Float32BufferAttribute(winPts, 3))
      const winLines = new Three.LineSegments(winGeom, winFrameMat)
      winLines.renderOrder = 4
      frameGroup.add(winLines)
      farWindowLinesByFace[face] = winLines
    }

    if (divPts.length > 0) {
      const divGeom = new Three.BufferGeometry()
      divGeom.setAttribute('position', new Three.Float32BufferAttribute(divPts, 3))
      const divLines = new Three.LineSegments(divGeom, divLineMat)
      divLines.renderOrder = 4
      frameGroup.add(divLines)
      farDividerLinesByFace[face] = divLines
    }

    // Thin outer outline for this wall face (top rail + two side posts)
    const outerPts: number[] =
      face === 'right'
        ? [hx, h, -hy, hx, h, hy, hx, 0, -hy, hx, h, -hy, hx, 0, hy, hx, h, hy]
        : face === 'left'
          ? [-hx, h, -hy, -hx, h, hy, -hx, 0, -hy, -hx, h, -hy, -hx, 0, hy, -hx, h, hy]
          : face === 'front'
            ? [-hx, h, -hy, hx, h, -hy, -hx, 0, -hy, -hx, h, -hy, hx, 0, -hy, hx, h, -hy]
            : [-hx, h, hy, hx, h, hy, -hx, 0, hy, -hx, h, hy, hx, 0, hy, hx, h, hy]

    const outerGeom = new Three.BufferGeometry()
    outerGeom.setAttribute('position', new Three.Float32BufferAttribute(outerPts, 3))
    const outerLines = new Three.LineSegments(outerGeom, cabinOutlineMat)
    outerLines.renderOrder = 4
    frameGroup.add(outerLines)
    outerOutlineByFace[face] = outerLines
  }

  return {
    floorGroup,
    frameGroup,
    farWallByFace,
    farSkyByFace,
    farWindowLinesByFace,
    farDividerLinesByFace,
    outerOutlineByFace,
    skyMat,
  }
}

/**
 * Builds thick 3D border quads around a sunlit window opening in warm amber.
 */
export function pushThickOpeningFrame(
  positions: number[],
  opening: Opening,
  vehicle: Vehicle,
): void {
  const hx = vehicle.width / 2
  const hy = vehicle.length / 2
  const h = vehicle.height
  const limitAlong = opening.face === 'left' || opening.face === 'right' ? hy : hx

  const from = Math.max(-limitAlong, Math.min(limitAlong, opening.from))
  const to = Math.max(-limitAlong, Math.min(limitAlong, opening.to))
  const bottom = Math.max(0, Math.min(h, opening.bottom))
  const top = Math.max(0, Math.min(h, opening.top))
  if (to - from <= 0.01 || top - bottom <= 0.01) return

  const halfBar = Math.max(0.02, Math.min(0.036, vehicle.length * 0.0036))
  const out = 0.008

  const b = createMergedBuilder()
  const dummy: [number, number, number] = [1, 1, 1]
  pushColoredFaceQuad(b, opening.face, hx, hy, from - halfBar, to + halfBar, bottom - halfBar, bottom + halfBar, dummy, out)
  pushColoredFaceQuad(b, opening.face, hx, hy, from - halfBar, to + halfBar, top - halfBar, top + halfBar, dummy, out)
  pushColoredFaceQuad(b, opening.face, hx, hy, from - halfBar, from + halfBar, bottom - halfBar, top + halfBar, dummy, out)
  pushColoredFaceQuad(b, opening.face, hx, hy, to - halfBar, to + halfBar, bottom - halfBar, top + halfBar, dummy, out)

  for (let i = 0; i < b.positions.length; i++) {
    positions.push(b.positions[i])
  }
}

/**
 * Builds a thick, high-contrast outline around the active seated figure
 * (inverted-hull silhouette of the exact seated person + bold floor halo).
 */
export function buildActiveSeatOutline(
  Three: typeof THREE,
  vehicle: Vehicle,
  color: string,
): { group: THREE.Group; outlineMat: THREE.MeshBasicMaterial; ringMat: THREE.MeshBasicMaterial } {
  const group = new Three.Group()
  const outlineMat = new Three.MeshBasicMaterial({
    color,
    side: Three.BackSide,
  })
  const ringMat = new Three.MeshBasicMaterial({
    color,
    side: Three.DoubleSide,
  })

  const pad = vehicle.id === 'bus' ? 0.03 : 0.026
  const hullGeom = buildSeatedPersonGeometry(Three, pad)
  const hullMesh = new Three.Mesh(hullGeom, outlineMat)
  hullMesh.renderOrder = 3
  group.add(hullMesh)

  const hw = vehicle.id === 'bus' ? 0.185 : 0.21
  const frontZ = -0.34
  const backZ = 0.24
  const strip = vehicle.id === 'bus' ? 0.044 : 0.04
  const y = 0.02

  const ringBuilder = createMergedBuilder()
  const w: [number, number, number] = [1, 1, 1]
  const addBar = (bw: number, bd: number, px: number, pz: number) => {
    const g = new Three.PlaneGeometry(bw, bd)
    appendGeometry(
      ringBuilder,
      g,
      makeTransform(Three, px, y, pz, -Math.PI / 2),
      w,
      1.0,
    )
    g.dispose()
  }
  addBar(hw * 2 + strip, strip, 0, frontZ)
  addBar(hw * 2 + strip, strip, 0, backZ)
  const sideLen = backZ - frontZ + strip
  addBar(strip, sideLen, -hw, (frontZ + backZ) / 2)
  addBar(strip, sideLen, hw, (frontZ + backZ) / 2)

  const ringMesh = new Three.Mesh(finalizeMergedGeometry(Three, ringBuilder), ringMat)
  ringMesh.renderOrder = 3
  group.add(ringMesh)

  group.visible = false
  return { group, outlineMat, ringMat }
}
