import type { Face, Seat, Vec3, Vehicle, VehicleId } from '@/core/types'
import type { CabinBox } from './light'

export type CabinZoomMode = 'whole' | 'seat'

export const CABIN_CAMERA_PITCH_RAD = 0.54
export const CABIN_SEAT_PITCH_RAD = 0.58
export const CABIN_CAMERA_FOV_DEG = 36
export const CABIN_FIT_MARGIN_PX = 14

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI
const LAP_FORWARD_M = 0.3

/**
 * Starting yaw (radians, behind and to the right of the vehicle) for whole-vehicle view.
 * Longer vehicles start closer to broadside so they run across the width of the box
 * while staying comfortably tall and centred.
 */
export function defaultCabinYaw(vehicleId: VehicleId): number {
  switch (vehicleId) {
    case 'car':
      return 0.52 // ~30 deg
    case 'van':
      return 0.76 // ~44 deg
    case 'jeepney':
      return 0.84 // ~48 deg
    case 'bus':
      return 0.94 // ~54 deg
    case 'walk':
      return 0
  }
}

/**
 * Finds the horizontal x coordinate of the main aisle from gaps between seat x values
 * (never hardcoding seat ids or a fixed side). Falls back to 0 when there is no split aisle.
 */
export function findAisleCenterX(vehicle: Vehicle): number {
  const regular = vehicle.seats.filter(
    (s) => !s.isDriver && !s.label.startsWith('Back bench'),
  )
  const rowsByY = new Map<number, Seat[]>()
  for (const s of regular) {
    const key = Math.round(s.y * 100)
    const list = rowsByY.get(key)
    if (list) list.push(s)
    else rowsByY.set(key, [s])
  }

  let gapSum = 0
  let gapCount = 0
  for (const row of rowsByY.values()) {
    if (row.length < 2) continue
    const sorted = [...row].sort((a, b) => a.x - b.x)
    let bestGap = 0
    let bestMid = 0
    for (let i = 0; i + 1 < sorted.length; i++) {
      const gap = sorted[i + 1].x - sorted[i].x
      if (gap > bestGap) {
        bestGap = gap
        bestMid = (sorted[i].x + sorted[i + 1].x) * 0.5
      }
    }
    if (bestGap >= 0.55) {
      gapSum += bestMid
      gapCount++
    }
  }

  return gapCount > 0 ? gapSum / gapCount : 0
}

/**
 * Starting yaw for "My seat" mode: starts on the aisle side of the active seat
 * (slightly ahead for forward-facing seats so the head and torso are unobstructed,
 * and across the aisle for inward-facing jeepney bench seats).
 */
export function seatModeDefaultYaw(vehicle: Vehicle, seat: Seat | null): number {
  if (!seat) return defaultCabinYaw(vehicle.id)
  const aisleX = findAisleCenterX(vehicle)

  // Jeepney inward-facing benches: view from the centre aisle toward the passenger
  if (seat.facing === 90) return 1.25
  if (seat.facing === 270) return -1.25

  // Forward-facing seats: start from the aisle side, slightly ahead so the backrest
  // sits behind the passenger and head/torso are clearly visible.
  const aisleIsRight = seat.x <= aisleX
  return aisleIsRight ? 2.02 : -2.02
}

/** Default zoom mode: "My seat" for the 11 m bus, whole vehicle for the others. */
export function defaultZoomMode(vehicleId: VehicleId): CabinZoomMode {
  return vehicleId === 'bus' ? 'seat' : 'whole'
}

/** Human label for the whole-vehicle toggle button (car has no toggle). */
export function wholeVehicleToggleLabel(vehicleId: VehicleId): string {
  switch (vehicleId) {
    case 'bus':
      return 'Whole bus'
    case 'van':
      return 'Whole van'
    case 'jeepney':
      return 'Whole jeepney'
    case 'car':
      return 'Whole car'
    case 'walk':
      return 'On foot'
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

export interface FrontIndicatorState {
  x: number
  y: number
  visible: boolean
  /** True in "My seat" mode: render a small arrow pointing toward the front at the viewport edge. */
  isEdgeArrow: boolean
  /** Arrow rotation angle in degrees (0 = pointing right, -90 = up, 180 = left, 90 = down). */
  angleDeg: number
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

/** Returns the seated figure's head and lap points in Three.js Y-up space. */
export function seatHeadAndLapThree(seat: Seat): { head: Vec3; lap: Vec3; feet: Vec3 } {
  const facingRad = seat.facing * DEG2RAD
  const sinF = Math.sin(facingRad)
  const cosF = Math.cos(facingRad)
  return {
    head: [seat.x, 1.1, -seat.y],
    lap: [seat.x + LAP_FORWARD_M * sinF, 0.5, -(seat.y + LAP_FORWARD_M * cosF)],
    feet: [seat.x + 0.28 * sinF, 0.06, -(seat.y + 0.28 * cosF)],
  }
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
 * Computes camera position, centred target, and exact zoom so all 8 cabin corners
 * fit cleanly inside the viewport with `marginPx` margin and dead-centre framing
 * at any horizontal yaw angle.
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

  const toCam: Vec3 = [cosP * sinY, sinP, cosP * cosY]
  const forward: Vec3 = [-toCam[0], -toCam[1], -toCam[2]]
  const right = normalize3(cross3(forward, [0, 1, 0]))
  const up = cross3(right, forward)

  const baseDist = Math.max(3.5, Math.hypot(cabin.width, cabin.length, cabin.height) * 1.85)
  const tanHalfFov = Math.tan(fovDeg * DEG2RAD * 0.5)

  let target: Vec3 = [0, cabin.height * 0.5, 0]
  let position: Vec3 = [
    target[0] + baseDist * toCam[0],
    target[1] + baseDist * toCam[1],
    target[2] + baseDist * toCam[2],
  ]

  // Converge projected bounding-box centre to exact (0, 0) in NDC
  for (let iter = 0; iter < 4; iter++) {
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

/** Default focus target in Three.js space for "My seat" close-up view. */
export function seatFocusTargetThree(seat: Seat): Vec3 {
  return [seat.x, 0.74, -seat.y]
}

/**
 * Computes close-up camera parameters centred around `target` (typically the active
 * seat) with an elevated angle showing ~3 rows around the seat and the seated person
 * >= 70 px tall in a 340 x 260 box while keeping head and lap inside the viewport.
 */
export function computeSeatCamera(
  target: Vec3,
  yawRad: number,
  viewportWidth: number,
  viewportHeight: number,
  pitchRad = CABIN_SEAT_PITCH_RAD,
  fovDeg = CABIN_CAMERA_FOV_DEG,
): FittedCameraParams {
  const w = Math.max(1, viewportWidth)
  const h = Math.max(1, viewportHeight)
  const aspect = w / h

  const cosP = Math.cos(pitchRad)
  const sinP = Math.sin(pitchRad)
  const sinY = Math.sin(yawRad)
  const cosY = Math.cos(yawRad)

  // Distance ~3.25 m at 33 deg pitch gives ~3 rows across and ~110 px tall seated person.
  const distance = 3.25
  const position: Vec3 = [
    target[0] + distance * cosP * sinY,
    target[1] + distance * sinP,
    target[2] + distance * cosP * cosY,
  ]

  return { position, target, zoom: 1, fovDeg, aspect }
}

/**
 * Returns the two cabin wall faces nearest the viewer for a given yaw angle.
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

/**
 * Places the "Front" indicator:
 * - In "whole" mode: shown just outside the front end only when the front end is in view,
 *   scored to stay clear of every passenger figure.
 * - In "seat" ("My seat") mode: shows a small edge-pinned arrow + "Front" pointing
 *   toward the front of the vehicle at the viewport edge.
 */
export function computeFrontIndicator(
  vehicle: Vehicle,
  cam: FittedCameraParams,
  width: number,
  height: number,
  mode: CabinZoomMode,
): FrontIndicatorState {
  const hx = vehicle.width / 2
  const hy = vehicle.length / 2
  const h = vehicle.height

  if (mode === 'seat') {
    const p0 = projectPointToViewport(cam.target, cam, width, height)
    const p1 = projectPointToViewport(
      [cam.target[0], cam.target[1], cam.target[2] - 0.6],
      cam,
      width,
      height,
    )
    let dx = p1.x - p0.x
    let dy = p1.y - p0.y
    const len = Math.hypot(dx, dy)
    if (len > 1e-4) {
      dx /= len
      dy /= len
    } else {
      dx = 0
      dy = -1
    }

    const cx = width * 0.5
    const cy = height * 0.5
    const padX = 38
    const padY = 16
    const maxRx = Math.max(10, cx - padX)
    const maxRy = Math.max(10, cy - padY)

    const tx = Math.abs(dx) > 1e-6 ? maxRx / Math.abs(dx) : Infinity
    const ty = Math.abs(dy) > 1e-6 ? maxRy / Math.abs(dy) : Infinity
    const t = Math.min(tx, ty)

    return {
      x: cx + dx * t,
      y: cy + dy * t,
      visible: true,
      isEdgeArrow: true,
      angleDeg: Math.atan2(dy, dx) * RAD2DEG,
    }
  }

  const frontMid2 = projectPointToViewport([0, h * 0.3, -hy], cam, width, height)
  const frontVisible =
    frontMid2.inFront &&
    frontMid2.x >= -8 &&
    frontMid2.x <= width + 8 &&
    frontMid2.y >= -8 &&
    frontMid2.y <= height + 8

  if (!frontVisible) {
    return { x: width / 2, y: 14, visible: false, isEdgeArrow: false, angleDeg: -90 }
  }

  const center2 = projectPointToViewport([0, h * 0.45, 0], cam, width, height)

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

  const figurePts: Array<{ x: number; y: number }> = []
  for (const seat of vehicle.seats) {
    for (const fy of [0.5, 0.8, 1.12]) {
      const p = projectPointToViewport([seat.x, fy, -seat.y], cam, width, height)
      if (p.inFront) figurePts.push({ x: p.x, y: p.y })
    }
  }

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

  return {
    x: bestPoint.x,
    y: bestPoint.y,
    visible: true,
    isEdgeArrow: false,
    angleDeg: Math.atan2(dy, dx) * RAD2DEG,
  }
}
