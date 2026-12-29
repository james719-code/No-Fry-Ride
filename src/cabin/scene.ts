import type * as THREE from 'three'
import { seatExposure } from '@/core/exposure'
import { sunPosition, sunVector } from '@/core/sun'
import type { Face, Opening, Sample, Seat, SunPosition, Vec3, Vehicle, VehicleId } from '@/core/types'
import { VEHICLES } from '@/core/vehicles'
import { exposureToStep, readRoutePalette, type ExposureScale } from '@/map/routeLayer'
import type { MapTheme } from '@/map/style'
import { floorPatch, lightShaftFaces, openingCorners, sunEntersFace, type CabinBox } from './light'
import { formatCabinStatus } from './status'

export const CABIN_CAMERA_PITCH_RAD = 0.54
export const CABIN_CAMERA_FOV_DEG = 36
export const CABIN_FIT_MARGIN_PX = 14

const DEG2RAD = Math.PI / 180

/**
 * Starting yaw (radians, behind and to the right of the vehicle).
 * Longer vehicles start closer to broadside so they run across the width of the box.
 */
export function defaultCabinYaw(vehicleId: VehicleId): number {
  switch (vehicleId) {
    case 'car':
      return 0.52 // ~30 deg
    case 'van':
      return 0.78 // ~45 deg
    case 'jeepney':
      return 0.88 // ~50 deg
    case 'bus':
      return 1.15 // ~66 deg
  }
}

export interface FittedCameraParams {
  position: Vec3
  target: Vec3
  zoom: number
  fovDeg: number
  aspect: number
}

export interface ProjectedViewportPoint {
  x: number
  y: number
  ndcX: number
  ndcY: number
  inFront: boolean
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2])
  if (len <= 1e-12) return [0, 0, 1]
  return [v[0] / len, v[1] / len, v[2] / len]
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/** Returns the 8 corners of the cabin box in Three.js Y-up coordinates (x right, y up, -z forward). */
export function cabinCornersThree(cabin: CabinBox): Vec3[] {
  const hx = cabin.width / 2
  const hy = cabin.length / 2
  const h = cabin.height
  return [
    [-hx, 0, -hy],
    [hx, 0, -hy],
    [hx, 0, hy],
    [-hx, 0, hy],
    [-hx, h, -hy],
    [hx, h, -hy],
    [hx, h, hy],
    [-hx, h, hy],
  ]
}

/**
 * Pure perspective projection matching Three.js PerspectiveCamera(fovDeg, aspect) + zoom.
 * Points are in Three.js Y-up space.
 */
export function projectPointToViewport(
  point: Vec3,
  cam: FittedCameraParams,
  viewportWidth: number,
  viewportHeight: number,
): ProjectedViewportPoint {
  const forward = normalize3([
    cam.target[0] - cam.position[0],
    cam.target[1] - cam.position[1],
    cam.target[2] - cam.position[2],
  ])
  const right = normalize3(cross3(forward, [0, 1, 0]))
  const up = cross3(right, forward)

  const rel: Vec3 = [
    point[0] - cam.position[0],
    point[1] - cam.position[1],
    point[2] - cam.position[2],
  ]

  const xCam = dot3(rel, right)
  const yCam = dot3(rel, up)
  const depth = dot3(rel, forward)

  if (depth <= 1e-6) {
    return { x: viewportWidth / 2, y: viewportHeight / 2, ndcX: 0, ndcY: 0, inFront: false }
  }

  const tanHalfFov = Math.tan(cam.fovDeg * DEG2RAD * 0.5)
  const ndcX = (xCam / (depth * tanHalfFov * cam.aspect)) * cam.zoom
  const ndcY = (yCam / (depth * tanHalfFov)) * cam.zoom

  return {
    x: (ndcX * 0.5 + 0.5) * viewportWidth,
    y: (-ndcY * 0.5 + 0.5) * viewportHeight,
    ndcX,
    ndcY,
    inFront: true,
  }
}

/**
 * Computes camera position, centered target, and exact zoom so all 8 cabin corners
 * fit cleanly inside the viewport with `marginPx` margin at any horizontal yaw angle.
 */
export function computeFittedCamera(
  cabin: CabinBox,
  yawRad: number,
  viewportWidth: number,
  viewportHeight: number,
  marginPx = CABIN_FIT_MARGIN_PX,
  pitchRad = CABIN_CAMERA_PITCH_RAD,
  fovDeg = CABIN_CAMERA_FOV_DEG,
): FittedCameraParams {
  const w = Math.max(1, viewportWidth)
  const h = Math.max(1, viewportHeight)
  const aspect = w / h
  const corners = cabinCornersThree(cabin)

  const cosP = Math.cos(pitchRad)
  const sinP = Math.sin(pitchRad)
  const sinY = Math.sin(yawRad)
  const cosY = Math.cos(yawRad)

  // Unit vector from target toward camera
  const toCam: Vec3 = [cosP * sinY, sinP, cosP * cosY]
  const forward: Vec3 = [-toCam[0], -toCam[1], -toCam[2]]
  const right = normalize3(cross3(forward, [0, 1, 0]))
  const up = cross3(right, forward)

  // Comfortable perspective distance proportional to cabin diagonal
  const baseDist = Math.max(3.5, Math.hypot(cabin.width, cabin.length, cabin.height) * 1.85)
  const tanHalfFov = Math.tan(fovDeg * DEG2RAD * 0.5)

  let target: Vec3 = [0, cabin.height * 0.5, 0]
  let position: Vec3 = [
    target[0] + baseDist * toCam[0],
    target[1] + baseDist * toCam[1],
    target[2] + baseDist * toCam[2],
  ]

  // Center the perspective-projected bounding box in 3 quick iterations
  for (let iter = 0; iter < 3; iter++) {
    position = [
      target[0] + baseDist * toCam[0],
      target[1] + baseDist * toCam[1],
      target[2] + baseDist * toCam[2],
    ]
    const probe: FittedCameraParams = { position, target, zoom: 1, fovDeg, aspect }
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity

    for (const c of corners) {
      const p = projectPointToViewport(c, probe, w, h)
      if (p.ndcX < minX) minX = p.ndcX
      if (p.ndcX > maxX) maxX = p.ndcX
      if (p.ndcY < minY) minY = p.ndcY
      if (p.ndcY > maxY) maxY = p.ndcY
    }

    const cx = (minX + maxX) * 0.5
    const cy = (minY + maxY) * 0.5
    const shiftR = cx * baseDist * tanHalfFov * aspect
    const shiftU = cy * baseDist * tanHalfFov

    target = [
      target[0] + shiftR * right[0] + shiftU * up[0],
      target[1] + shiftR * right[1] + shiftU * up[1],
      target[2] + shiftR * right[2] + shiftU * up[2],
    ]
  }

  position = [
    target[0] + baseDist * toCam[0],
    target[1] + baseDist * toCam[1],
    target[2] + baseDist * toCam[2],
  ]

  const finalProbe: FittedCameraParams = { position, target, zoom: 1, fovDeg, aspect }
  let maxAbsX = 1e-6
  let maxAbsY = 1e-6
  for (const c of corners) {
    const p = projectPointToViewport(c, finalProbe, w, h)
    const ax = Math.abs(p.ndcX)
    const ay = Math.abs(p.ndcY)
    if (ax > maxAbsX) maxAbsX = ax
    if (ay > maxAbsY) maxAbsY = ay
  }

  const safeMarginX = Math.min(marginPx, w * 0.35)
  const safeMarginY = Math.min(marginPx, h * 0.35)
  const availX = Math.max(0.05, (w - 2 * safeMarginX) / w)
  const availY = Math.max(0.05, (h - 2 * safeMarginY) / h)

  const zoom = Math.min(availX / maxAbsX, availY / maxAbsY)
  return { position, target, zoom, fovDeg, aspect }
}

/**
 * Returns the two cabin wall faces nearest the viewer for a given yaw angle.
 * Those two walls skip fill so passengers are never hidden behind near walls.
 */
export function nearestWallFaces(yawRad: number): [Face, Face] {
  const sinY = Math.sin(yawRad)
  const cosY = Math.cos(yawRad)
  const scored: Array<{ face: Face; dot: number }> = [
    { face: 'right', dot: sinY },
    { face: 'left', dot: -sinY },
    { face: 'back', dot: cosY },
    { face: 'front', dot: -cosY },
  ]
  scored.sort((a, b) => b.dot - a.dot)
  return [scored[0].face, scored[1].face]
}

export interface CabinPalette {
  stageBg: string
  floor: string
  cabinOutline: string
  wallFill: string
  wallFillOpacity: number
  windowFrame: string
  seatNeutral: string
  driverWheel: string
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
    // Card is #1B2533 (L ~ 0.018); cabinOutline #95A9C4 gives > 6:1 contrast against card.
    return {
      stageBg: readCssColor('--card', '#1B2533'),
      floor: '#243347',
      cabinOutline: '#95A9C4',
      wallFill: '#8DA4BF',
      wallFillOpacity: 0.12,
      windowFrame: '#C5D5E8',
      seatNeutral: '#3A4C63',
      driverWheel: '#9BB0C9',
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
    floor: '#EFEAE0',
    cabinOutline: '#5C6674',
    wallFill: '#788494',
    wallFillOpacity: 0.1,
    windowFrame: '#333F4F',
    seatNeutral: '#D4CEC2',
    driverWheel: '#4F5A69',
    activeOutline: '#141A22',
    sunPatch: '#FFE169',
    sunPatchBorder: '#E59B1B',
    sunShaft: '#FFE169',
    sunWindowOutline: '#D97B12',
    steps: routePalette.steps,
  }
}

/**
 * Adds subtle directional vertex shading (top/front = 1.0 exact CSS colour,
 * sides slightly darker ~0.82-0.90) so unlit MeshBasicMaterial figures keep
 * clear 3D form while preserving true --exposure-1..--exposure-5 hues.
 */
function applySubtleVertexShading(
  Three: typeof THREE,
  geometry: THREE.BufferGeometry,
  minShade = 0.8,
): void {
  const normal = geometry.getAttribute('normal')
  if (!normal) return
  const count = normal.count
  const colors = new Float32Array(count * 3)

  for (let i = 0; i < count; i++) {
    const nx = normal.getX(i)
    const ny = normal.getY(i)
    const nz = normal.getZ(i)
    // Pure 1.0 on top/upper faces, subtle darkening on sides and lower underside
    const raw = 0.89 + 0.11 * ny + 0.045 * (-nz) + 0.03 * nx
    const s = Math.max(minShade, Math.min(1.0, raw))
    colors[i * 3] = s
    colors[i * 3 + 1] = s
    colors[i * 3 + 2] = s
  }

  geometry.setAttribute('color', new Three.BufferAttribute(colors, 3))
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()

  root.traverse((obj) => {
    const candidate = obj as {
      geometry?: THREE.BufferGeometry
      material?: THREE.Material | THREE.Material[]
    }
    if (candidate.geometry) {
      geometries.add(candidate.geometry)
    }
    if (Array.isArray(candidate.material)) {
      for (const m of candidate.material) materials.add(m)
    } else if (candidate.material) {
      materials.add(candidate.material)
    }
  })

  for (const g of geometries) g.dispose()
  for (const m of materials) m.dispose()
}

function pushQuadVertices(
  positions: number[],
  v0: Vec3,
  v1: Vec3,
  v2: Vec3,
  v3: Vec3,
): void {
  positions.push(
    v0[0], v0[1], v0[2],
    v1[0], v1[1], v1[2],
    v2[0], v2[1], v2[2],
    v0[0], v0[1], v0[2],
    v2[0], v2[1], v2[2],
    v3[0], v3[1], v3[2],
  )
}

function toThree(p: Vec3): Vec3 {
  return [p[0], p[2], -p[1]]
}

function pushFacePanelQuad(
  positions: number[],
  face: Face,
  hx: number,
  hy: number,
  u0: number,
  u1: number,
  z0: number,
  z1: number,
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

  pushQuadVertices(positions, v0, v1, v2, v3)
}

interface ShellBuildResult {
  floorGroup: THREE.Group
  frameGroup: THREE.Group
  wallFillByFace: Record<Face, THREE.Mesh | null>
  materials: {
    floor: THREE.MeshBasicMaterial
    cabinOutline: THREE.LineBasicMaterial
    wallFill: THREE.MeshBasicMaterial
    windowFrame: THREE.LineBasicMaterial
  }
}

/**
 * Builds the cabin floor (for the backdrop pass, beneath patches & shafts),
 * high-contrast outlines, window opening outlines, and per-face light wall fills
 * (so the two nearest walls can hide fill). No roof mesh is added.
 */
function buildCabinShell(
  Three: typeof THREE,
  vehicle: Vehicle,
  palette: CabinPalette,
): ShellBuildResult {
  const floorGroup = new Three.Group()
  const frameGroup = new Three.Group()
  const hx = vehicle.width / 2
  const hy = vehicle.length / 2
  const h = vehicle.height

  const floorMat = new Three.MeshBasicMaterial({ color: palette.floor })
  const cabinOutlineMat = new Three.LineBasicMaterial({ color: palette.cabinOutline })
  const wallFillMat = new Three.MeshBasicMaterial({
    color: palette.wallFill,
    transparent: true,
    opacity: palette.wallFillOpacity,
    depthWrite: false,
    side: Three.DoubleSide,
  })
  const windowFrameMat = new Three.LineBasicMaterial({ color: palette.windowFrame })

  // Solid floor slab with top at y = 0 (drawn in backdrop pass before patches & shafts)
  const floorGeom = new Three.BoxGeometry(vehicle.width, 0.04, vehicle.length)
  const floorMesh = new Three.Mesh(floorGeom, floorMat)
  floorMesh.position.set(0, -0.02, 0)
  floorMesh.renderOrder = 0
  floorGroup.add(floorMesh)

  // Full cabin wireframe outline: floor perimeter, corner posts, roofline rail, front arrow
  const chevronSpan = Math.min(0.28, vehicle.width * 0.18)
  const outlinePts: number[] = [
    // Floor rectangle
    -hx, 0.004, -hy, hx, 0.004, -hy,
    hx, 0.004, -hy, hx, 0.004, hy,
    hx, 0.004, hy, -hx, 0.004, hy,
    -hx, 0.004, hy, -hx, 0.004, -hy,
    // Top roofline rectangle (open top, no roof fill)
    -hx, h, -hy, hx, h, -hy,
    hx, h, -hy, hx, h, hy,
    hx, h, hy, -hx, h, hy,
    -hx, h, hy, -hx, h, -hy,
    // Four vertical corner posts
    -hx, 0, -hy, -hx, h, -hy,
    hx, 0, -hy, hx, h, -hy,
    hx, 0, hy, hx, h, hy,
    -hx, 0, hy, -hx, h, hy,
    // Subtle front directional chevron on floor edge
    -chevronSpan, 0.006, -(hy + 0.08), 0, 0.006, -(hy + 0.28),
    chevronSpan, 0.006, -(hy + 0.08), 0, 0.006, -(hy + 0.28),
  ]
  const outlineGeom = new Three.BufferGeometry()
  outlineGeom.setAttribute('position', new Three.Float32BufferAttribute(outlinePts, 3))
  const outlineLines = new Three.LineSegments(outlineGeom, cabinOutlineMat)
  outlineLines.renderOrder = 4
  frameGroup.add(outlineLines)

  // Per-face light wall fill panels decomposed around window openings
  const wallFillByFace: Record<Face, THREE.Mesh | null> = {
    left: null,
    right: null,
    front: null,
    back: null,
  }
  const faces: Face[] = ['left', 'right', 'front', 'back']

  for (const face of faces) {
    const halfSpan = face === 'left' || face === 'right' ? hy : hx
    const faceOpenings = vehicle.openings
      .filter((o) => o.face === face)
      .sort((a, b) => a.from - b.from)

    const wallPos: number[] = []
    let cursor = -halfSpan
    for (const o of faceOpenings) {
      const from = Math.max(-halfSpan, Math.min(halfSpan, o.from))
      const to = Math.max(-halfSpan, Math.min(halfSpan, o.to))
      const bottom = Math.max(0, Math.min(h, o.bottom))
      const top = Math.max(0, Math.min(h, o.top))

      if (from > cursor) {
        pushFacePanelQuad(wallPos, face, hx, hy, cursor, from, 0, h)
      }
      pushFacePanelQuad(wallPos, face, hx, hy, from, to, 0, bottom)
      pushFacePanelQuad(wallPos, face, hx, hy, from, to, top, h)
      cursor = Math.max(cursor, to)
    }
    if (cursor < halfSpan) {
      pushFacePanelQuad(wallPos, face, hx, hy, cursor, halfSpan, 0, h)
    }

    if (wallPos.length > 0) {
      const wallGeom = new Three.BufferGeometry()
      wallGeom.setAttribute('position', new Three.Float32BufferAttribute(wallPos, 3))
      const wallMesh = new Three.Mesh(wallGeom, wallFillMat)
      wallMesh.renderOrder = 4
      frameGroup.add(wallMesh)
      wallFillByFace[face] = wallMesh
    }
  }

  // Thin outlines around every window opening
  const winPts: number[] = []
  for (const opening of vehicle.openings) {
    const corners = openingCorners(opening, vehicle)
    if (!corners) continue
    const t = corners.map(toThree)
    for (let i = 0; i < 4; i++) {
      const a = t[i]
      const b = t[(i + 1) % 4]
      winPts.push(a[0], a[1], a[2], b[0], b[1], b[2])
    }
  }
  if (winPts.length > 0) {
    const winGeom = new Three.BufferGeometry()
    winGeom.setAttribute('position', new Three.Float32BufferAttribute(winPts, 3))
    const winLines = new Three.LineSegments(winGeom, windowFrameMat)
    winLines.renderOrder = 4
    frameGroup.add(winLines)
  }

  return {
    floorGroup,
    frameGroup,
    wallFillByFace,
    materials: {
      floor: floorMat,
      cabinOutline: cabinOutlineMat,
      wallFill: wallFillMat,
      windowFrame: windowFrameMat,
    },
  }
}

interface SeatBuildResult {
  group: THREE.Group
  seatMaterials: Map<string, THREE.MeshBasicMaterial>
  seatById: Map<string, Seat>
  pickTargets: THREE.Object3D[]
  seatNeutralMat: THREE.MeshBasicMaterial
  driverWheelMat: THREE.MeshBasicMaterial
}

/**
 * Builds quiet neutral seats (never tinted by exposure) and unlit seated figures
 * (head, torso, lap, legs) with subtle vertex shading so colours match --exposure-1..--exposure-5.
 */
function buildSeatsAndFigures(
  Three: typeof THREE,
  vehicle: Vehicle,
  palette: CabinPalette,
): SeatBuildResult {
  const group = new Three.Group()
  const seatMaterials = new Map<string, THREE.MeshBasicMaterial>()
  const seatById = new Map<string, Seat>()
  const pickTargets: THREE.Object3D[] = []

  const seatNeutralMat = new Three.MeshBasicMaterial({
    color: palette.seatNeutral,
    vertexColors: true,
  })
  const driverWheelMat = new Three.MeshBasicMaterial({ color: palette.driverWheel })
  const hitMat = new Three.MeshBasicMaterial({ visible: false })

  const seatW = vehicle.id === 'jeepney' ? 0.32 : 0.35
  const cushionGeom = new Three.BoxGeometry(seatW, 0.08, 0.32)
  const backrestGeom = new Three.BoxGeometry(seatW, 0.44, 0.07)
  const baseGeom = new Three.BoxGeometry(seatW * 0.72, 0.3, 0.24)
  applySubtleVertexShading(Three, cushionGeom, 0.82)
  applySubtleVertexShading(Three, backrestGeom, 0.82)
  applySubtleVertexShading(Three, baseGeom, 0.78)

  // Seated figure geometry (aligned with HEAD_Z=1.1, TORSO_Z=0.75, LAP_Z=0.5)
  const headGeom = new Three.SphereGeometry(0.11, 14, 10)
  const torsoGeom = new Three.CylinderGeometry(0.115, 0.13, 0.36, 12)
  torsoGeom.scale(1.08, 1, 0.72)
  const lapGeom = new Three.BoxGeometry(0.24, 0.12, 0.28)
  const legsGeom = new Three.BoxGeometry(0.21, 0.3, 0.1)
  applySubtleVertexShading(Three, headGeom, 0.82)
  applySubtleVertexShading(Three, torsoGeom, 0.8)
  applySubtleVertexShading(Three, lapGeom, 0.82)
  applySubtleVertexShading(Three, legsGeom, 0.8)

  const hitGeom = new Three.BoxGeometry(0.4, 1.26, 0.5)
  const wheelGeom = new Three.TorusGeometry(0.14, 0.022, 8, 18)
  const columnGeom = new Three.CylinderGeometry(0.022, 0.025, 0.34, 8)

  for (const seat of vehicle.seats) {
    seatById.set(seat.id, seat)

    const seatGroup = new Three.Group()
    seatGroup.position.set(seat.x, 0, -seat.y)
    seatGroup.rotation.y = -seat.facing * DEG2RAD

    // Quiet neutral seat frame
    const base = new Three.Mesh(baseGeom, seatNeutralMat)
    base.position.set(0, 0.15, 0.03)
    base.renderOrder = 3
    seatGroup.add(base)

    const cushion = new Three.Mesh(cushionGeom, seatNeutralMat)
    cushion.position.set(0, 0.34, -0.01)
    cushion.renderOrder = 3
    seatGroup.add(cushion)

    const backrest = new Three.Mesh(backrestGeom, seatNeutralMat)
    backrest.position.set(0, 0.57, 0.14)
    backrest.renderOrder = 3
    seatGroup.add(backrest)

    if (seat.isDriver) {
      const wheel = new Three.Mesh(wheelGeom, driverWheelMat)
      wheel.position.set(0, 0.78, -0.3)
      wheel.rotation.x = 0.45
      wheel.renderOrder = 3
      seatGroup.add(wheel)

      const column = new Three.Mesh(columnGeom, driverWheelMat)
      column.position.set(0, 0.62, -0.36)
      column.rotation.x = 0.55
      column.renderOrder = 3
      seatGroup.add(column)
    }

    // Unlit seated figure coloured directly from --exposure-1..--exposure-5
    const figureMat = new Three.MeshBasicMaterial({
      color: palette.steps[1],
      vertexColors: true,
    })
    seatMaterials.set(seat.id, figureMat)

    const head = new Three.Mesh(headGeom, figureMat)
    head.position.set(0, 1.1, 0.02)
    head.renderOrder = 3
    seatGroup.add(head)

    const torso = new Three.Mesh(torsoGeom, figureMat)
    torso.position.set(0, 0.75, 0.04)
    torso.renderOrder = 3
    seatGroup.add(torso)

    const lap = new Three.Mesh(lapGeom, figureMat)
    lap.position.set(0, 0.5, -0.11)
    lap.renderOrder = 3
    seatGroup.add(lap)

    const legs = new Three.Mesh(legsGeom, figureMat)
    legs.position.set(0, 0.25, -0.22)
    legs.renderOrder = 3
    seatGroup.add(legs)

    if (!seat.isDriver) {
      const hitMesh = new Three.Mesh(hitGeom, hitMat)
      hitMesh.position.set(0, 0.62, -0.04)
      hitMesh.userData.seatId = seat.id
      seatGroup.add(hitMesh)
      pickTargets.push(hitMesh)
    }

    group.add(seatGroup)
  }

  return {
    group,
    seatMaterials,
    seatById,
    pickTargets,
    seatNeutralMat,
    driverWheelMat,
  }
}

/**
 * Builds a thick, high-contrast outline around the active seated figure
 * (inverted-hull silhouette shell + bold floor halo) scaled for legibility.
 */
function buildActiveSeatOutline(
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

  const pad = vehicle.id === 'bus' ? 0.052 : 0.038

  const headOutline = new Three.Mesh(
    new Three.SphereGeometry(0.11 + pad, 14, 10),
    outlineMat,
  )
  headOutline.position.set(0, 1.1, 0.02)
  headOutline.renderOrder = 3
  group.add(headOutline)

  const torsoOutlineGeom = new Three.CylinderGeometry(
    0.115 + pad * 0.9,
    0.13 + pad * 0.9,
    0.36 + pad * 1.6,
    12,
  )
  torsoOutlineGeom.scale(1.08, 1, 0.76)
  const torsoOutline = new Three.Mesh(torsoOutlineGeom, outlineMat)
  torsoOutline.position.set(0, 0.75, 0.04)
  torsoOutline.renderOrder = 3
  group.add(torsoOutline)

  const lapOutline = new Three.Mesh(
    new Three.BoxGeometry(0.24 + pad * 1.9, 0.12 + pad * 1.8, 0.28 + pad * 1.8),
    outlineMat,
  )
  lapOutline.position.set(0, 0.5, -0.11)
  lapOutline.renderOrder = 3
  group.add(lapOutline)

  const legsOutline = new Three.Mesh(
    new Three.BoxGeometry(0.21 + pad * 1.7, 0.3 + pad * 1.4, 0.1 + pad * 1.7),
    outlineMat,
  )
  legsOutline.position.set(0, 0.25, -0.22)
  legsOutline.renderOrder = 3
  group.add(legsOutline)

  // Bold rectangular floor halo
  const hw = 0.23
  const frontZ = -0.31
  const backZ = 0.23
  const strip = vehicle.id === 'bus' ? 0.06 : 0.044
  const y = 0.022

  const topBar = new Three.Mesh(new Three.PlaneGeometry(hw * 2 + strip, strip), ringMat)
  topBar.rotation.x = -Math.PI / 2
  topBar.position.set(0, y, frontZ)
  topBar.renderOrder = 3
  group.add(topBar)

  const botBar = new Three.Mesh(new Three.PlaneGeometry(hw * 2 + strip, strip), ringMat)
  botBar.rotation.x = -Math.PI / 2
  botBar.position.set(0, y, backZ)
  botBar.renderOrder = 3
  group.add(botBar)

  const sideLen = backZ - frontZ + strip
  const leftBar = new Three.Mesh(new Three.PlaneGeometry(strip, sideLen), ringMat)
  leftBar.rotation.x = -Math.PI / 2
  leftBar.position.set(-hw, y, (frontZ + backZ) / 2)
  leftBar.renderOrder = 3
  group.add(leftBar)

  const rightBar = new Three.Mesh(new Three.PlaneGeometry(strip, sideLen), ringMat)
  rightBar.rotation.x = -Math.PI / 2
  rightBar.position.set(hw, y, (frontZ + backZ) / 2)
  rightBar.renderOrder = 3
  group.add(rightBar)

  group.visible = false
  return { group, outlineMat, ringMat }
}

/**
 * Builds thick 3D border quads (so line thickness works on Windows WebGL/ANGLE)
 * around a sunlit window opening in warm amber.
 */
function pushThickOpeningFrame(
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

  const halfBar = Math.max(0.022, Math.min(0.044, vehicle.length * 0.0045))
  const out = 0.008

  // Bottom bar, top bar, start bar, end bar
  pushFacePanelQuad(positions, opening.face, hx, hy, from - halfBar, to + halfBar, bottom - halfBar, bottom + halfBar, out)
  pushFacePanelQuad(positions, opening.face, hx, hy, from - halfBar, to + halfBar, top - halfBar, top + halfBar, out)
  pushFacePanelQuad(positions, opening.face, hx, hy, from - halfBar, from + halfBar, bottom - halfBar, top + halfBar, out)
  pushFacePanelQuad(positions, opening.face, hx, hy, to - halfBar, to + halfBar, bottom - halfBar, top + halfBar, out)
}

export interface ProjectedLabelPoint {
  x: number
  y: number
  visible: boolean
}

/**
 * Places the "Front" badge just outside the front end of the cabin,
 * choosing an open point outside the projected cabin and figures.
 */
export function computeFrontLabelPosition(
  vehicle: Vehicle,
  cam: FittedCameraParams,
  width: number,
  height: number,
): ProjectedLabelPoint {
  const hx = vehicle.width / 2
  const hy = vehicle.length / 2
  const h = vehicle.height

  const center2 = projectPointToViewport([0, h * 0.45, 0], cam, width, height)
  const frontMid2 = projectPointToViewport([0, h * 0.3, -hy], cam, width, height)
  if (!frontMid2.inFront) {
    return { x: width / 2, y: 14, visible: false }
  }

  // Outward 2D direction from cabin center through front face
  let dx = frontMid2.x - center2.x
  let dy = frontMid2.y - center2.y
  const dLen = Math.hypot(dx, dy)
  if (dLen > 1e-3) {
    dx /= dLen
    dy /= dLen
  } else {
    dx = 0
    dy = -1
  }
  const px = -dy
  const py = dx

  // Project front face corners to find outer edge along d
  const frontCorners: Vec3[] = [
    [-hx, 0, -hy],
    [hx, 0, -hy],
    [-hx, h, -hy],
    [hx, h, -hy],
  ]
  const frontPts = frontCorners.map((c) => projectPointToViewport(c, cam, width, height))
  let maxAlongD = 0
  let frontSpanPerp = 0
  for (const pt of frontPts) {
    const rx = pt.x - frontMid2.x
    const ry = pt.y - frontMid2.y
    const along = rx * dx + ry * dy
    const across = Math.abs(rx * px + ry * py)
    if (along > maxAlongD) maxAlongD = along
    if (across > frontSpanPerp) frontSpanPerp = across
  }

  // Project all seated figures (head, torso, lap) so we never place "Front" on top of any figure
  const figurePts: Array<{ x: number; y: number }> = []
  for (const seat of vehicle.seats) {
    for (const fy of [0.5, 0.8, 1.12]) {
      const p = projectPointToViewport([seat.x, fy, -seat.y], cam, width, height)
      if (p.inFront) figurePts.push({ x: p.x, y: p.y })
    }
  }

  // Also include the 8 cabin corners to avoid overlapping the cabin box when possible
  const cabinPts = cabinCornersThree(vehicle).map((c) =>
    projectPointToViewport(c, cam, width, height),
  )
  let cabinMinX = Infinity
  let cabinMaxX = -Infinity
  let cabinMinY = Infinity
  let cabinMaxY = -Infinity
  for (const pt of cabinPts) {
    if (pt.x < cabinMinX) cabinMinX = pt.x
    if (pt.x > cabinMaxX) cabinMaxX = pt.x
    if (pt.y < cabinMinY) cabinMinY = pt.y
    if (pt.y > cabinMaxY) cabinMaxY = pt.y
  }

  const padX = 24
  const padY = 12
  const clamp = (x: number, y: number) => ({
    x: Math.max(padX, Math.min(width - padX, x)),
    y: Math.max(padY, Math.min(height - padY, y)),
  })

  // Generate candidate positions just outside the front end (straight out, and nudged tangentially)
  const outDist = maxAlongD + 16
  const perpStep = Math.max(18, frontSpanPerp + 12)
  const rawCandidates = [
    { x: frontMid2.x + dx * outDist, y: frontMid2.y + dy * outDist },
    { x: frontMid2.x + dx * (outDist + 10), y: frontMid2.y + dy * (outDist + 10) },
    { x: frontMid2.x + dx * (maxAlongD + 6) + px * perpStep, y: frontMid2.y + dy * (maxAlongD + 6) + py * perpStep },
    { x: frontMid2.x + dx * (maxAlongD + 6) - px * perpStep, y: frontMid2.y + dy * (maxAlongD + 6) - py * perpStep },
    { x: frontMid2.x + px * (perpStep + 10), y: frontMid2.y + py * (perpStep + 10) },
    { x: frontMid2.x - px * (perpStep + 10), y: frontMid2.y - py * (perpStep + 10) },
    { x: frontMid2.x, y: Math.min(...frontPts.map((p) => p.y)) - 14 },
    { x: frontMid2.x, y: Math.max(...frontPts.map((p) => p.y)) + 14 },
    { x: Math.min(...frontPts.map((p) => p.x)) - 26, y: frontMid2.y },
    { x: Math.max(...frontPts.map((p) => p.x)) + 26, y: frontMid2.y },
  ]

  let bestPoint = clamp(rawCandidates[0].x, rawCandidates[0].y)
  let bestScore = -Infinity

  for (const raw of rawCandidates) {
    const pt = clamp(raw.x, raw.y)
    let minFigDist = Infinity
    for (const f of figurePts) {
      const dist = Math.hypot(pt.x - f.x, pt.y - f.y)
      if (dist < minFigDist) minFigDist = dist
    }

    const distToFront = Math.hypot(pt.x - frontMid2.x, pt.y - frontMid2.y)
    const outsideFront = (pt.x - frontMid2.x) * dx + (pt.y - frontMid2.y) * dy
    const outsideBox =
      pt.x < cabinMinX - 4 ||
      pt.x > cabinMaxX + 4 ||
      pt.y < cabinMinY - 4 ||
      pt.y > cabinMaxY + 4

    // Heavily penalize landing anywhere near a figure; prefer staying right outside the front end
    const figurePenalty = minFigDist < 28 ? (28 - minFigDist) * 20 : 0
    const score =
      Math.min(minFigDist, 42) * 2.5 -
      figurePenalty +
      (outsideBox ? 16 : 0) +
      Math.min(outsideFront, 30) * 0.6 -
      distToFront * 0.45

    if (score > bestScore) {
      bestScore = score
      bestPoint = pt
    }
  }

  return { x: bestPoint.x, y: bestPoint.y, visible: true }
}

export interface CabinSceneController {
  setVehicle(vehicleId: VehicleId): void
  setActiveSeat(seatId: string | null): void
  setTheme(theme: MapTheme): void
  setSample(sample: Sample | null): string
  setYaw(yawRad: number): void
  getYaw(): number
  resize(width: number, height: number): void
  pickSeat(offsetX: number, offsetY: number): string | null
  getFrontLabelPoint(): ProjectedLabelPoint
  getActiveSeatLabelPoint(): ProjectedLabelPoint
  render(): void
  dispose(): void
}

export function createCabinScene(
  Three: typeof THREE,
  canvas: HTMLCanvasElement,
  initial: {
    vehicleId: VehicleId
    activeSeatId: string | null
    theme: MapTheme
    width: number
    height: number
  },
): CabinSceneController {
  let theme: MapTheme = initial.theme
  let palette = readCabinPalette(theme)
  let vehicle: Vehicle = VEHICLES[initial.vehicleId]
  let activeSeatId: string | null = initial.activeSeatId
  let currentSample: Sample | null = null
  let yaw = defaultCabinYaw(initial.vehicleId)
  let width = Math.max(1, initial.width)
  let height = Math.max(1, initial.height)
  let fittedCam = computeFittedCamera(vehicle, yaw, width, height)

  const renderer = new Three.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'low-power',
  })
  renderer.outputColorSpace = Three.SRGBColorSpace
  renderer.toneMapping = Three.NoToneMapping
  renderer.autoClear = false
  renderer.setPixelRatio(
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
  )
  renderer.setSize(width, height, false)

  // Two-pass scenes:
  // 1. backdropScene: stage background, floor, warm yellow floor patches, and very faint shafts (no depth write).
  // 2. foregroundScene: opaque seats, unlit exposure-coloured figures, active outline, far-wall fills, and window/cabin outlines.
  // Rendering backdropScene first guarantees shafts never tint any figure.
  const backdropScene = new Three.Scene()
  backdropScene.background = new Three.Color(palette.stageBg)
  const foregroundScene = new Three.Scene()

  const camera = new Three.PerspectiveCamera(CABIN_CAMERA_FOV_DEG, width / height, 0.1, 120)

  // Clear warm yellow floor patches (backdrop pass, after floor)
  const floorPatchMat = new Three.MeshBasicMaterial({
    color: palette.sunPatch,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: Three.DoubleSide,
  })
  const floorPatchBorderMat = new Three.LineBasicMaterial({
    color: palette.sunPatchBorder,
    transparent: true,
    opacity: 0.9,
  })
  // Very faint shafts drawn in backdrop pass (before figures, depthWrite false -> never tints figures)
  const shaftMat = new Three.MeshBasicMaterial({
    color: palette.sunShaft,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    side: Three.DoubleSide,
  })
  // Bold amber border bars around sunlit window openings
  const litWindowBarMat = new Three.MeshBasicMaterial({
    color: palette.sunWindowOutline,
    side: Three.DoubleSide,
  })

  const floorPatchMesh = new Three.Mesh(new Three.BufferGeometry(), floorPatchMat)
  floorPatchMesh.renderOrder = 1
  floorPatchMesh.visible = false
  backdropScene.add(floorPatchMesh)

  const floorPatchBorder = new Three.LineSegments(
    new Three.BufferGeometry(),
    floorPatchBorderMat,
  )
  floorPatchBorder.renderOrder = 1
  floorPatchBorder.visible = false
  backdropScene.add(floorPatchBorder)

  const shaftMesh = new Three.Mesh(new Three.BufferGeometry(), shaftMat)
  shaftMesh.renderOrder = 2
  shaftMesh.visible = false
  backdropScene.add(shaftMesh)

  const litWindowBars = new Three.Mesh(new Three.BufferGeometry(), litWindowBarMat)
  litWindowBars.renderOrder = 5
  litWindowBars.visible = false
  foregroundScene.add(litWindowBars)

  const raycaster = new Three.Raycaster()
  const pointerNdc = new Three.Vector2()

  let shell: ShellBuildResult | null = null
  let seatsBuild: SeatBuildResult | null = null
  let activeOutline: ReturnType<typeof buildActiveSeatOutline> | null = null

  function updateWallFillVisibility(): void {
    if (!shell) return
    const [nearA, nearB] = nearestWallFaces(yaw)
    const faces: Face[] = ['left', 'right', 'front', 'back']
    for (const face of faces) {
      const mesh = shell.wallFillByFace[face]
      if (!mesh) continue
      mesh.visible = face !== nearA && face !== nearB
    }
  }

  function updateCamera(): void {
    fittedCam = computeFittedCamera(vehicle, yaw, width, height)
    camera.fov = fittedCam.fovDeg
    camera.aspect = fittedCam.aspect
    camera.zoom = fittedCam.zoom
    camera.position.set(
      fittedCam.position[0],
      fittedCam.position[1],
      fittedCam.position[2],
    )
    camera.lookAt(fittedCam.target[0], fittedCam.target[1], fittedCam.target[2])
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    updateWallFillVisibility()
  }

  function syncActiveSeatOutline(): void {
    if (!activeOutline) return
    const seat = activeSeatId ? seatsBuild?.seatById.get(activeSeatId) : undefined
    if (!seat) {
      activeOutline.group.visible = false
      return
    }
    activeOutline.group.position.set(seat.x, 0, -seat.y)
    activeOutline.group.rotation.y = -seat.facing * DEG2RAD
    activeOutline.group.visible = true
  }

  function rebuildVehicle(): void {
    if (shell) {
      backdropScene.remove(shell.floorGroup)
      foregroundScene.remove(shell.frameGroup)
      disposeObjectTree(shell.floorGroup)
      disposeObjectTree(shell.frameGroup)
      shell = null
    }
    if (seatsBuild) {
      foregroundScene.remove(seatsBuild.group)
      disposeObjectTree(seatsBuild.group)
      seatsBuild = null
    }
    if (activeOutline) {
      foregroundScene.remove(activeOutline.group)
      disposeObjectTree(activeOutline.group)
      activeOutline = null
    }

    shell = buildCabinShell(Three, vehicle, palette)
    backdropScene.add(shell.floorGroup)
    foregroundScene.add(shell.frameGroup)

    seatsBuild = buildSeatsAndFigures(Three, vehicle, palette)
    foregroundScene.add(seatsBuild.group)

    activeOutline = buildActiveSeatOutline(Three, vehicle, palette.activeOutline)
    foregroundScene.add(activeOutline.group)

    updateCamera()
    syncActiveSeatOutline()
  }

  function clearSunlightGeometry(): void {
    floorPatchMesh.visible = false
    floorPatchBorder.visible = false
    shaftMesh.visible = false
    litWindowBars.visible = false
  }

  function setGeometryPositions(
    target: THREE.Mesh | THREE.LineSegments,
    positions: number[],
  ): void {
    target.geometry.dispose()
    if (positions.length === 0) {
      target.geometry = new Three.BufferGeometry()
      target.visible = false
      return
    }
    const geom = new Three.BufferGeometry()
    geom.setAttribute('position', new Three.Float32BufferAttribute(positions, 3))
    target.geometry = geom
    target.visible = true
  }

  function applySample(sample: Sample | null): string {
    currentSample = sample
    if (!sample) {
      clearSunlightGeometry()
      if (seatsBuild) {
        for (const mat of seatsBuild.seatMaterials.values()) {
          mat.color.set(palette.steps[1])
        }
      }
      return ''
    }

    if (sample.ferry) {
      clearSunlightGeometry()
      if (seatsBuild) {
        for (const mat of seatsBuild.seatMaterials.values()) {
          mat.color.set(palette.steps[1])
        }
      }
      return 'On the ferry'
    }

    const sun: SunPosition = sunPosition(sample.timeMs, sample.lng, sample.lat)
    const sunDir: Vec3 = sunVector(sun, sample.heading)
    const statusText = formatCabinStatus(sample, sun, sunDir)

    if (sun.elevation <= 0 || sunDir[2] <= 0) {
      clearSunlightGeometry()
      if (seatsBuild) {
        for (const mat of seatsBuild.seatMaterials.values()) {
          mat.color.set(palette.steps[1])
        }
      }
      return statusText
    }

    const patchTris: number[] = []
    const patchBorderPts: number[] = []
    const shaftTris: number[] = []
    const litBarTris: number[] = []

    for (const opening of vehicle.openings) {
      if (!sunEntersFace(opening.face, sunDir)) continue

      pushThickOpeningFrame(litBarTris, opening, vehicle)

      const patch = floorPatch(opening, vehicle, sunDir)
      if (patch && patch.length >= 3) {
        const p0 = patch[0]
        for (let i = 1; i + 1 < patch.length; i++) {
          const p1 = patch[i]
          const p2 = patch[i + 1]
          patchTris.push(
            p0[0], 0.012, -p0[1],
            p1[0], 0.012, -p1[1],
            p2[0], 0.012, -p2[1],
          )
        }
        for (let i = 0; i < patch.length; i++) {
          const a = patch[i]
          const b = patch[(i + 1) % patch.length]
          patchBorderPts.push(a[0], 0.015, -a[1], b[0], 0.015, -b[1])
        }
      }

      const faces = lightShaftFaces(opening, vehicle, sunDir)
      if (faces) {
        for (const face of faces) {
          if (face.length < 3) continue
          const f0 = toThree(face[0])
          for (let i = 1; i + 1 < face.length; i++) {
            const f1 = toThree(face[i])
            const f2 = toThree(face[i + 1])
            shaftTris.push(
              f0[0], f0[1], f0[2],
              f1[0], f1[1], f1[2],
              f2[0], f2[1], f2[2],
            )
          }
        }
      }
    }

    setGeometryPositions(floorPatchMesh, patchTris)
    setGeometryPositions(floorPatchBorder, patchBorderPts)
    setGeometryPositions(shaftMesh, shaftTris)
    setGeometryPositions(litWindowBars, litBarTris)

    if (seatsBuild) {
      for (const seat of vehicle.seats) {
        const mat = seatsBuild.seatMaterials.get(seat.id)
        if (!mat) continue
        const exposure = seatExposure(vehicle, seat, sunDir)
        const step = exposureToStep(exposure)
        mat.color.set(palette.steps[step])
      }
    }

    return statusText
  }

  function applyPalette(): void {
    backdropScene.background = new Three.Color(palette.stageBg)
    if (shell) {
      shell.materials.floor.color.set(palette.floor)
      shell.materials.cabinOutline.color.set(palette.cabinOutline)
      shell.materials.wallFill.color.set(palette.wallFill)
      shell.materials.wallFill.opacity = palette.wallFillOpacity
      shell.materials.windowFrame.color.set(palette.windowFrame)
    }
    if (seatsBuild) {
      seatsBuild.seatNeutralMat.color.set(palette.seatNeutral)
      seatsBuild.driverWheelMat.color.set(palette.driverWheel)
    }
    if (activeOutline) {
      activeOutline.outlineMat.color.set(palette.activeOutline)
      activeOutline.ringMat.color.set(palette.activeOutline)
    }

    floorPatchMat.color.set(palette.sunPatch)
    floorPatchBorderMat.color.set(palette.sunPatchBorder)
    shaftMat.color.set(palette.sunShaft)
    litWindowBarMat.color.set(palette.sunWindowOutline)

    applySample(currentSample)
  }

  rebuildVehicle()

  return {
    setVehicle(vehicleId: VehicleId) {
      const next = VEHICLES[vehicleId]
      if (next === vehicle) return
      vehicle = next
      yaw = defaultCabinYaw(vehicleId)
      rebuildVehicle()
      applySample(currentSample)
    },

    setActiveSeat(seatId: string | null) {
      activeSeatId = seatId
      syncActiveSeatOutline()
    },

    setTheme(nextTheme: MapTheme) {
      theme = nextTheme
      palette = readCabinPalette(theme)
      applyPalette()
    },

    setSample(sample: Sample | null): string {
      return applySample(sample)
    },

    setYaw(nextYaw: number) {
      yaw = nextYaw
      updateCamera()
    },

    getYaw() {
      return yaw
    },

    resize(nextWidth: number, nextHeight: number) {
      const w = Math.max(1, Math.round(nextWidth))
      const h = Math.max(1, Math.round(nextHeight))
      if (w === width && h === height) return
      width = w
      height = h
      renderer.setSize(width, height, false)
      updateCamera()
    },

    pickSeat(offsetX: number, offsetY: number): string | null {
      if (!seatsBuild || width <= 0 || height <= 0) return null
      pointerNdc.set((offsetX / width) * 2 - 1, -(offsetY / height) * 2 + 1)
      raycaster.setFromCamera(pointerNdc, camera)
      const hits = raycaster.intersectObjects(seatsBuild.pickTargets, false)
      if (hits.length === 0) return null
      const seatId = hits[0].object.userData.seatId
      return typeof seatId === 'string' ? seatId : null
    },

    getFrontLabelPoint(): ProjectedLabelPoint {
      return computeFrontLabelPosition(vehicle, fittedCam, width, height)
    },

    getActiveSeatLabelPoint(): ProjectedLabelPoint {
      const seat = activeSeatId ? seatsBuild?.seatById.get(activeSeatId) : undefined
      if (!seat) {
        return { x: 0, y: 0, visible: false }
      }
      const projected = projectPointToViewport(
        [seat.x, 1.32, -seat.y],
        fittedCam,
        width,
        height,
      )
      if (!projected.inFront) {
        return { x: 0, y: 0, visible: false }
      }
      return {
        x: Math.max(22, Math.min(width - 22, projected.x)),
        y: Math.max(22, Math.min(height - 10, projected.y)),
        visible: true,
      }
    },

    render() {
      renderer.clear()
      renderer.render(backdropScene, camera)
      renderer.render(foregroundScene, camera)
    },

    dispose() {
      if (shell) {
        disposeObjectTree(shell.floorGroup)
        disposeObjectTree(shell.frameGroup)
        shell = null
      }
      if (seatsBuild) {
        disposeObjectTree(seatsBuild.group)
        seatsBuild = null
      }
      if (activeOutline) {
        disposeObjectTree(activeOutline.group)
        activeOutline = null
      }
      floorPatchMesh.geometry.dispose()
      floorPatchMat.dispose()
      floorPatchBorder.geometry.dispose()
      floorPatchBorderMat.dispose()
      shaftMesh.geometry.dispose()
      shaftMat.dispose()
      litWindowBars.geometry.dispose()
      litWindowBarMat.dispose()
      renderer.dispose()
    },
  }
}
