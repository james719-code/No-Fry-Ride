import type { Sample, SunPosition, Vec3, VehicleId } from '@/core/types'
import { formatPhClockTime } from '@/hooks/usePlayback'

const VEHICLE_HEADINGS: Record<VehicleId, string> = {
  car: 'Inside the car',
  van: 'Inside the van',
  jeepney: 'Inside the jeepney',
  bus: 'Inside the bus',
  walk: 'On foot',
}

const DIRECTION_SECTORS = [
  'sun from the front',
  'sun from the front right',
  'sun from the right',
  'sun from the back right',
  'sun from the back',
  'sun from the back left',
  'sun from the left',
  'sun from the front left',
] as const

const RAD2DEG = 180 / Math.PI

/** Heading for the cabin view, e.g. "Inside the jeepney". */
export function cabinHeading(vehicleId: VehicleId): string {
  return VEHICLE_HEADINGS[vehicleId]
}

/**
 * Describes where the sun sits relative to the vehicle in plain words,
 * e.g. "sun from the front right" or "sun overhead".
 */
export function describeSunDirection(sunDir: Vec3): string {
  const [dx, dy, dz] = sunDir
  const len = Math.hypot(dx, dy, dz)
  const horiz = Math.hypot(dx, dy)

  if (len <= 1e-12 || horiz / len < 0.14) {
    return 'sun overhead'
  }

  const deg = (((Math.atan2(dx, dy) * RAD2DEG) % 360) + 360) % 360
  const sector = Math.floor(((deg + 22.5) % 360) / 45)
  return DIRECTION_SECTORS[sector] ?? 'sun from the front'
}

/**
 * Live one-line readout for the cabin view:
 * - On a ferry: "On the ferry"
 * - At night: "No sun now"
 * - Behind a mountain: e.g. "5:10 PM: sun behind a mountain"
 * - Daytime on road: e.g. "8:45 AM: sun from the left, on this seat now"
 *   or "8:45 AM: sun from the left, this seat is shaded" (when activeSeatExposure is given).
 */
export function formatCabinStatus(
  sample: Sample,
  sun: SunPosition,
  sunDir: Vec3,
  activeSeatExposure?: number,
): string {
  if (sample.ferry) return 'On the ferry'
  if (sun.elevation <= 0 || sunDir[2] <= 0) return 'No sun now'
  if ((sample.openSky ?? 1) <= 0) {
    return `${formatPhClockTime(sample.timeMs)}: sun behind a mountain`
  }
  const base = `${formatPhClockTime(sample.timeMs)}: ${describeSunDirection(sunDir)}`
  if (activeSeatExposure === undefined) return base
  return activeSeatExposure > 0
    ? `${base}, on this seat now`
    : `${base}, this seat is shaded`
}

/** Formats a ferry duration in seconds into a compact phrase such as "2 h 45 min" or "40 min". */
export function formatFerryDuration(seconds: number): string {
  const totalMin = Math.max(1, Math.round(seconds / 60))
  if (totalMin < 60) return `${totalMin} min`
  const hours = Math.floor(totalMin / 60)
  const mins = totalMin % 60
  return mins === 0 ? `${hours} h` : `${hours} h ${mins} min`
}

/**
 * Returns a one-line ferry note when any sample is on a ferry,
 * or null when the trip is road-only.
 */
export function formatFerryNote(samples: readonly Sample[]): string | null {
  let hasFerry = false
  let ferrySeconds = 0

  for (const sample of samples) {
    if (sample.ferry) {
      hasFerry = true
      if (Number.isFinite(sample.durationS) && sample.durationS > 0) {
        ferrySeconds += sample.durationS
      }
    }
  }

  if (!hasFerry) return null
  return `Includes a ferry, about ${formatFerryDuration(ferrySeconds)}. Seat times cover the road part only.`
}
