import type { Sample } from '@/core/types'

/**
 * How the map is looking at the trip:
 * - route: the whole trip, seen from above
 * - follow: behind the vehicle, moving along the road
 * - roof: just over the roof, close enough to see where the sun strikes
 * - free: wherever the person has moved the map
 */
export type MapViewMode = 'route' | 'follow' | 'roof' | 'free'

/** Space covered by panels, in pixels, so the map can keep its subject in the open part. */
export interface MapInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface ChaseCamera {
  center: [number, number]
  zoom: number
  pitch: number
  bearing: number
}

const CHASE = {
  follow: { zoom: 13.8, pitch: 60, metresPerSecond: 1500 },
  roof: { zoom: 17, pitch: 73, metresPerSecond: 400 },
} as const

/** The whole trip plays in this long from above; closer views need more time to be watchable. */
const OVERVIEW_S = 30
const LONGEST_S = 300

export function isChase(mode: MapViewMode): mode is 'follow' | 'roof' {
  return mode === 'follow' || mode === 'roof'
}

/** Playback speed for a view, where 1 plays the whole trip in 30 seconds. */
export function playbackRate(mode: MapViewMode, distanceM: number): number {
  if (!isChase(mode)) return 1
  const seconds = Math.min(LONGEST_S, distanceM / CHASE[mode].metresPerSecond)
  return seconds > OVERVIEW_S ? OVERVIEW_S / seconds : 1
}

export function shortestTurn(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180
}

/** Turns the camera toward the road ahead without snapping at every bend. */
export function easeBearing(bearing: number, heading: number, elapsedMs: number): number {
  return bearing + shortestTurn(bearing, heading) * (1 - Math.exp(-Math.max(0, elapsedMs) / 420))
}

export function chaseCamera(mode: 'follow' | 'roof', sample: Sample, bearing: number): ChaseCamera {
  return { center: [sample.lng, sample.lat], zoom: CHASE[mode].zoom, pitch: CHASE[mode].pitch, bearing }
}

/** Glides from one camera to another. It slides over the vehicle first, then drops down to it. */
export function blendCamera(from: ChaseCamera, to: ChaseCamera, progress: number): ChaseCamera {
  const t = Math.max(0, Math.min(1, progress))
  const ease = t * t * (3 - 2 * t)
  const slide = 1 - (1 - ease) ** 4
  const mix = (a: number, b: number, k: number) => a + (b - a) * k
  return {
    center: [mix(from.center[0], to.center[0], slide), mix(from.center[1], to.center[1], slide)],
    zoom: mix(from.zoom, to.zoom, ease),
    pitch: mix(from.pitch, to.pitch, ease),
    bearing: from.bearing + shortestTurn(from.bearing, to.bearing) * ease,
  }
}
