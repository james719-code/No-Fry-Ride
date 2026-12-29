import type { Vec3 } from '@/core/types'

export type GroundPoint = [right: number, forward: number]

/** Very low suns would throw shadows across the whole map, so they stop lengthening here. */
const LOWEST_UP = 0.17

/**
 * Outline of the shadow a box-shaped vehicle throws on flat ground, in the vehicle's own frame.
 * `sunDir` points toward the sun. Empty when the sun is down.
 */
export function boxShadow(
  box: { width: number; front: number; back: number; height: number },
  sunDir: Vec3,
): GroundPoint[] {
  const [sx, sy, sz] = sunDir
  if (sz <= 0) return []
  const reach = box.height / Math.max(sz, LOWEST_UP)
  const points: GroundPoint[] = []
  for (const x of [-box.width / 2, box.width / 2]) {
    for (const y of [-box.back, box.front]) {
      points.push([x, y], [x - sx * reach, y - sy * reach])
    }
  }
  return convexHull(points)
}

function convexHull(points: GroundPoint[]): GroundPoint[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: GroundPoint, a: GroundPoint, b: GroundPoint) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: GroundPoint[]) => {
    const line: GroundPoint[] = []
    for (const p of list) {
      while (line.length >= 2 && cross(line[line.length - 2], line[line.length - 1], p) <= 1e-9) line.pop()
      line.push(p)
    }
    line.pop()
    return line
  }
  return [...half(sorted), ...half(sorted.reverse())]
}
