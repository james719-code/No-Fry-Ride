import type { LngLat, Route, Sample } from './types'

const EARTH_RADIUS_M = 6371000
const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI
const MAX_SAMPLE_S = 15
const MIN_SEGMENT_M = 1e-6

function haversineM(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * DEG2RAD
  const dLng = (b[0] - a[0]) * DEG2RAD
  const lat1 = a[1] * DEG2RAD
  const lat2 = b[1] * DEG2RAD
  const sinDLat = Math.sin(dLat / 2)
  const sinDLng = Math.sin(dLng / 2)
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

function bearingDeg(a: LngLat, b: LngLat): number {
  const dLng = (b[0] - a[0]) * DEG2RAD
  const lat1 = a[1] * DEG2RAD
  const lat2 = b[1] * DEG2RAD
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  const deg = ((Math.atan2(y, x) * RAD2DEG) % 360 + 360) % 360
  return deg === 360 ? 0 : deg
}

/**
 * Splits a route into time-bounded samples (<= 15 s each after traffic),
 * never crossing segment boundaries and never applying traffic to ferries.
 */
export function buildSamples(route: Route, departMs: number, traffic: number): Sample[] {
  const { coords, durations, ferry } = route
  const segCount = coords.length - 1
  if (segCount < 1) return []

  const segDist = new Array<number>(segCount)
  const rawHeadings = new Array<number | null>(segCount)

  for (let i = 0; i < segCount; i++) {
    const d = haversineM(coords[i], coords[i + 1])
    segDist[i] = d
    rawHeadings[i] = d > MIN_SEGMENT_M ? bearingDeg(coords[i], coords[i + 1]) : null
  }

  // Borrow next usable heading, or previous usable heading, for zero-length segments.
  const headings = new Array<number>(segCount)
  let nextUsable: number | null = null
  for (let i = segCount - 1; i >= 0; i--) {
    if (rawHeadings[i] !== null) nextUsable = rawHeadings[i]
    headings[i] = nextUsable ?? Number.NaN
  }
  let prevUsable: number | null = null
  for (let i = 0; i < segCount; i++) {
    if (rawHeadings[i] !== null) {
      prevUsable = rawHeadings[i]
    } else if (Number.isNaN(headings[i])) {
      headings[i] = prevUsable ?? 0
    }
  }

  const samples: Sample[] = []
  let cumTimeS = 0
  let cumDistM = 0

  for (let i = 0; i < segCount; i++) {
    const isFerry = Boolean(ferry[i])
    const baseDurS = durations[i] ?? 0
    const segDurS = isFerry ? baseDurS : baseDurS * traffic
    const distM = segDist[i]

    if (segDurS > 0) {
      const a = coords[i]
      const b = coords[i + 1]
      const parts = Math.max(1, Math.ceil(segDurS / MAX_SAMPLE_S))
      const partDurS = segDurS / parts
      const heading = headings[i]

      for (let k = 0; k < parts; k++) {
        const frac = (k + 0.5) / parts
        samples.push({
          lng: a[0] + (b[0] - a[0]) * frac,
          lat: a[1] + (b[1] - a[1]) * frac,
          heading,
          timeMs: departMs + (cumTimeS + (k + 0.5) * partDurS) * 1000,
          durationS: partDurS,
          distanceM: cumDistM + distM * frac,
          ferry: isFerry,
        })
      }
      cumTimeS += segDurS
    }

    cumDistM += distM
  }

  return samples
}
