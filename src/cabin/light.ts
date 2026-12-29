import type { Face, Opening, Vec3, Vehicle } from '@/core/types'

/** Cabin box dimensions in metres: |x| <= width/2, |y| <= length/2, 0 <= z <= height. */
export type CabinBox = Pick<Vehicle, 'width' | 'length' | 'height'>

/** 2D floor point [x, y] in the vehicle frame (x = right, y = forward), metres. */
export type Point2 = [number, number]

/** 3D convex polygon in the vehicle frame [x, y, z] (x = right, y = forward, z = up). */
export type ShaftFace = Vec3[]

const DIR_EPS = 1e-9
const AREA_EPS = 1e-6
const VERTEX_EPS = 1e-9

function normalizeSunDir(sunDir: Vec3): Vec3 | null {
  const [dx, dy, dz] = sunDir
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) {
    return null
  }
  const len = Math.hypot(dx, dy, dz)
  if (len <= 1e-12) return null
  return [dx / len, dy / len, dz / len]
}

/**
 * Returns true when a unit vector toward the sun is above the horizon
 * and shines inward through the given cabin face.
 */
export function sunEntersFace(face: Face, unitSunDir: Vec3): boolean {
  const [dx, dy, dz] = unitSunDir
  if (dz <= DIR_EPS) return false
  switch (face) {
    case 'right':
      return dx > DIR_EPS
    case 'left':
      return dx < -DIR_EPS
    case 'front':
      return dy > DIR_EPS
    case 'back':
      return dy < -DIR_EPS
  }
}

/**
 * Returns the 4 corners of an opening rectangle on its cabin face in vehicle coordinates,
 * clamped to the cabin box so light never enters above the roof or below the floor.
 */
export function openingCorners(
  opening: Opening,
  cabin: CabinBox,
): [Vec3, Vec3, Vec3, Vec3] | null {
  const hx = cabin.width / 2
  const hy = cabin.length / 2
  const limitAlong = opening.face === 'left' || opening.face === 'right' ? hy : hx

  const from = Math.max(-limitAlong, Math.min(limitAlong, opening.from))
  const to = Math.max(-limitAlong, Math.min(limitAlong, opening.to))
  const bottom = Math.max(0, Math.min(cabin.height, opening.bottom))
  const top = Math.max(0, Math.min(cabin.height, opening.top))

  if (to - from <= DIR_EPS || top - bottom <= DIR_EPS) return null

  switch (opening.face) {
    case 'right':
      return [
        [hx, from, bottom],
        [hx, to, bottom],
        [hx, to, top],
        [hx, from, top],
      ]
    case 'left':
      return [
        [-hx, from, bottom],
        [-hx, to, bottom],
        [-hx, to, top],
        [-hx, from, top],
      ]
    case 'front':
      return [
        [from, hy, bottom],
        [to, hy, bottom],
        [to, hy, top],
        [from, hy, top],
      ]
    case 'back':
      return [
        [from, -hy, bottom],
        [to, -hy, bottom],
        [to, -hy, top],
        [from, -hy, top],
      ]
  }
}

function clipPolygon2D(
  poly: Point2[],
  isInside: (p: Point2) => boolean,
  intersect: (a: Point2, b: Point2) => Point2,
): Point2[] {
  if (poly.length === 0) return []
  const out: Point2[] = []
  let prev = poly[poly.length - 1]
  let prevIn = isInside(prev)

  for (const curr of poly) {
    const currIn = isInside(curr)
    if (currIn) {
      if (!prevIn) out.push(intersect(prev, curr))
      out.push(curr)
    } else if (prevIn) {
      out.push(intersect(prev, curr))
    }
    prev = curr
    prevIn = currIn
  }
  return out
}

function clipToFloorRect(poly: Point2[], hx: number, hy: number): Point2[] {
  let result = poly

  // x >= -hx
  result = clipPolygon2D(
    result,
    (p) => p[0] >= -hx,
    (a, b) => {
      const t = (-hx - a[0]) / (b[0] - a[0])
      return [-hx, a[1] + t * (b[1] - a[1])]
    },
  )
  // x <= hx
  result = clipPolygon2D(
    result,
    (p) => p[0] <= hx,
    (a, b) => {
      const t = (hx - a[0]) / (b[0] - a[0])
      return [hx, a[1] + t * (b[1] - a[1])]
    },
  )
  // y >= -hy
  result = clipPolygon2D(
    result,
    (p) => p[1] >= -hy,
    (a, b) => {
      const t = (-hy - a[1]) / (b[1] - a[1])
      return [a[0] + t * (b[0] - a[0]), -hy]
    },
  )
  // y <= hy
  result = clipPolygon2D(
    result,
    (p) => p[1] <= hy,
    (a, b) => {
      const t = (hy - a[1]) / (b[1] - a[1])
      return [a[0] + t * (b[0] - a[0]), hy]
    },
  )

  return result
}

function signedArea2D(poly: readonly Point2[]): number {
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return sum * 0.5
}

function dedupe2D(poly: readonly Point2[]): Point2[] {
  const out: Point2[] = []
  for (const pt of poly) {
    const prev = out[out.length - 1]
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > VERTEX_EPS) {
      out.push(pt)
    }
  }
  if (
    out.length > 1 &&
    Math.hypot(
      out[0][0] - out[out.length - 1][0],
      out[0][1] - out[out.length - 1][1],
    ) <= VERTEX_EPS
  ) {
    out.pop()
  }
  return out
}

/**
 * Projects a single window opening onto the cabin floor (z = 0) along the
 * sunlight direction (-sunDir) and clips the result to the cabin floor box.
 *
 * Returns a CCW polygon of [x, y] floor vertices, or null when the sun is
 * below the horizon, overhead, not on that opening's side, or misses the floor.
 */
export function floorPatch(
  opening: Opening,
  cabin: CabinBox,
  sunDir: Vec3,
): Point2[] | null {
  const unit = normalizeSunDir(sunDir)
  if (!unit) return null
  if (!sunEntersFace(opening.face, unit)) return null

  const corners = openingCorners(opening, cabin)
  if (!corners) return null

  const [dx, dy, dz] = unit
  const hx = cabin.width / 2
  const hy = cabin.length / 2

  const projected: Point2[] = corners.map(([x, y, z]) => {
    const t = z / dz
    return [x - t * dx, y - t * dy]
  })

  const clipped = dedupe2D(clipToFloorRect(projected, hx, hy)).map(
    ([x, y]): Point2 => [
      Math.max(-hx, Math.min(hx, x)),
      Math.max(-hy, Math.min(hy, y)),
    ],
  )

  if (clipped.length < 3) return null
  const area = signedArea2D(clipped)
  if (Math.abs(area) <= AREA_EPS) return null

  return area < 0 ? clipped.reverse() : clipped
}

function clipPolygon3D(
  poly: Vec3[],
  signedDist: (p: Vec3) => number,
): Vec3[] {
  if (poly.length === 0) return []
  const out: Vec3[] = []
  let prev = poly[poly.length - 1]
  let prevD = signedDist(prev)

  for (const curr of poly) {
    const currD = signedDist(curr)
    if (currD >= 0) {
      if (prevD < 0) {
        const t = prevD / (prevD - currD)
        out.push([
          prev[0] + t * (curr[0] - prev[0]),
          prev[1] + t * (curr[1] - prev[1]),
          prev[2] + t * (curr[2] - prev[2]),
        ])
      }
      out.push(curr)
    } else if (prevD >= 0) {
      const t = prevD / (prevD - currD)
      out.push([
        prev[0] + t * (curr[0] - prev[0]),
        prev[1] + t * (curr[1] - prev[1]),
        prev[2] + t * (curr[2] - prev[2]),
      ])
    }
    prev = curr
    prevD = currD
  }
  return out
}

function dedupe3D(poly: readonly Vec3[]): Vec3[] {
  const out: Vec3[] = []
  for (const pt of poly) {
    const prev = out[out.length - 1]
    if (
      !prev ||
      Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > VERTEX_EPS
    ) {
      out.push(pt)
    }
  }
  if (
    out.length > 1 &&
    Math.hypot(
      out[0][0] - out[out.length - 1][0],
      out[0][1] - out[out.length - 1][1],
      out[0][2] - out[out.length - 1][2],
    ) <= VERTEX_EPS
  ) {
    out.pop()
  }
  return out
}

function area3D(poly: readonly Vec3[]): number {
  if (poly.length < 3) return 0
  const [x0, y0, z0] = poly[0]
  let total = 0
  for (let i = 1; i + 1 < poly.length; i++) {
    const ax = poly[i][0] - x0
    const ay = poly[i][1] - y0
    const az = poly[i][2] - z0
    const bx = poly[i + 1][0] - x0
    const by = poly[i + 1][1] - y0
    const bz = poly[i + 1][2] - z0
    const cx = ay * bz - az * by
    const cy = az * bx - ax * bz
    const cz = ax * by - ay * bx
    total += 0.5 * Math.hypot(cx, cy, cz)
  }
  return total
}

/**
 * Computes the translucent 3D light shaft side polygons entering through an opening
 * along (-sunDir), clipped strictly to the cabin interior box (including the roof).
 *
 * Returns up to 4 convex 3D polygons (one per opening edge), or null when light
 * does not enter through this opening.
 */
export function lightShaftFaces(
  opening: Opening,
  cabin: CabinBox,
  sunDir: Vec3,
): ShaftFace[] | null {
  const unit = normalizeSunDir(sunDir)
  if (!unit) return null
  if (!sunEntersFace(opening.face, unit)) return null

  const corners = openingCorners(opening, cabin)
  if (!corners) return null

  const [dx, dy, dz] = unit
  const hx = cabin.width / 2
  const hy = cabin.length / 2
  const h = cabin.height
  const pad = 1e-6
  const maxTravel = Math.hypot(cabin.width, cabin.length, cabin.height) + 1

  const faces: ShaftFace[] = []

  for (let i = 0; i < 4; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % 4]
    const aFar: Vec3 = [
      a[0] - maxTravel * dx,
      a[1] - maxTravel * dy,
      a[2] - maxTravel * dz,
    ]
    const bFar: Vec3 = [
      b[0] - maxTravel * dx,
      b[1] - maxTravel * dy,
      b[2] - maxTravel * dz,
    ]

    let poly: Vec3[] = [a, b, bFar, aFar]
    poly = clipPolygon3D(poly, (p) => p[0] + hx + pad)
    poly = clipPolygon3D(poly, (p) => hx + pad - p[0])
    poly = clipPolygon3D(poly, (p) => p[1] + hy + pad)
    poly = clipPolygon3D(poly, (p) => hy + pad - p[1])
    poly = clipPolygon3D(poly, (p) => p[2] + pad)
    poly = clipPolygon3D(poly, (p) => h + pad - p[2])

    const cleaned = dedupe3D(poly).map(
      ([x, y, z]): Vec3 => [
        Math.max(-hx, Math.min(hx, x)),
        Math.max(-hy, Math.min(hy, y)),
        Math.max(0, Math.min(h, z)),
      ],
    )

    if (cleaned.length >= 3 && area3D(cleaned) > AREA_EPS) {
      faces.push(cleaned)
    }
  }

  return faces.length > 0 ? faces : null
}
