import type { Route, Sample } from './types'

/** Slopes are averaged over this much road each way, because single heights are a few metres off. */
const HALF_WINDOW_M = 150
const STEPS = 6
/** Steeper than any road a bus takes, so a larger value is an error in the heights. */
const STEEPEST = 0.18

/**
 * Sets how steeply the road climbs (+) or drops (-) in the direction of travel at each sample,
 * as rise over run. Uses a straight-line fit through the road heights around the sample.
 */
export function addSlopes(samples: Sample[], route: Route): void {
  const { heights, coords, ferry } = route
  if (!heights || heights.length !== coords.length || samples.length === 0) return

  const distance = new Float64Array(coords.length)
  for (let i = 1; i < coords.length; i++) {
    const [aLng, aLat] = coords[i - 1]
    const [bLng, bLat] = coords[i]
    const east = (bLng - aLng) * 111195 * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180))
    distance[i] = distance[i - 1] + Math.hypot(east, (bLat - aLat) * 111195)
  }
  const end = distance[coords.length - 1]

  let segment = 0
  const heightAt = (d: number): number => {
    while (segment > 0 && distance[segment] > d) segment--
    while (segment < coords.length - 2 && distance[segment + 1] < d) segment++
    const length = distance[segment + 1] - distance[segment]
    const t = length > 0 ? (d - distance[segment]) / length : 0
    return heights[segment] + (heights[segment + 1] - heights[segment]) * Math.max(0, Math.min(1, t))
  }

  for (const sample of samples) {
    if (sample.ferry) continue
    const middle = Math.max(0, Math.min(end, sample.distanceM))
    let n = 0
    let sumD = 0
    let sumH = 0
    let sumDH = 0
    let sumDD = 0
    for (let k = -STEPS; k <= STEPS; k++) {
      const off = (k / STEPS) * HALF_WINDOW_M
      const d = middle + off
      if (d < 0 || d > end) continue
      const h = heightAt(d)
      if (ferry[segment]) continue
      n++
      sumD += off
      sumH += h
      sumDH += off * h
      sumDD += off * off
    }
    const spread = n * sumDD - sumD * sumD
    if (n < 4 || spread <= 0) continue
    const slope = (n * sumDH - sumD * sumH) / spread
    if (Math.abs(slope) <= STEEPEST) sample.slope = slope
    else sample.slope = Math.sign(slope) * STEEPEST
  }
}
