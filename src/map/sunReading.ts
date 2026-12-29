import { describeSunDirection } from '@/cabin/status'
import { sunPosition, sunVector } from '@/core/sun'
import type { Sample } from '@/core/types'

export interface SunReading {
  height: string
  side: string
  /** Where the sun sits on the dial, or null when there is none to draw. */
  dot: { x: number; y: number } | null
  hidden: boolean
}

/** The dial is 72 units across. */
export const CENTRE = 36
export const HORIZON_R = 29

/** What the dial shows: the vehicle from above, nose up, with the sun around it. */
export function readSun(sample: Sample): SunReading {
  if (sample.ferry) return { height: 'Ferry', side: 'Seats not counted', dot: null, hidden: true }
  const sun = sunPosition(sample.timeMs, sample.lng, sample.lat)
  if (sun.elevation <= 0) return { height: 'Night', side: 'No sun now', dot: null, hidden: true }
  const dir = sunVector(sun, sample.heading)
  const across = Math.hypot(dir[0], dir[1]) || 1
  // Near the rim is a low sun, the middle is straight overhead
  const r = HORIZON_R * (1 - sun.elevation / 90)
  const hidden = (sample.openSky ?? 1) <= 0
  const side = describeSunDirection(dir)
  return {
    height: `${Math.max(1, Math.round(sun.elevation))}° high`,
    side: hidden ? 'Behind a mountain' : side.charAt(0).toUpperCase() + side.slice(1),
    dot: { x: CENTRE + (dir[0] / across) * r, y: CENTRE - (dir[1] / across) * r },
    hidden,
  }
}
