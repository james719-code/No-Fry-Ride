import { getPosition, getTimes } from 'suncalc'
import type { SunPosition, Vec3 } from './types'

const DEG2RAD = Math.PI / 180

/** Sun position at a UTC epoch timestamp and [lng, lat] location, in degrees. */
export function sunPosition(timeMs: number, lng: number, lat: number): SunPosition {
  const pos = getPosition(new Date(timeMs), lat, lng)
  const azimuth = ((pos.azimuth % 360) + 360) % 360
  return {
    azimuth: azimuth === 360 ? 0 : azimuth,
    elevation: pos.altitude,
  }
}

/** Philippine time, in minutes ahead of UTC. */
const PH_UTC_OFFSET_MIN = 480

/** Sunrise and sunset (UTC epoch ms) on the Philippine calendar day of `timeMs`, for a flat horizon. */
export function sunriseSunset(timeMs: number, lng: number, lat: number): { riseMs: number; setMs: number } | null {
  const { sunrise, sunset } = getTimes(new Date(timeMs), lat, lng, 0, PH_UTC_OFFSET_MIN)
  return sunrise && sunset ? { riseMs: sunrise.getTime(), setMs: sunset.getTime() } : null
}

/** A sun shining in level with a tilted floor still comes through the windows, so keep it just above. */
const LOWEST_UP = 1e-3

/**
 * Unit vector toward the sun in the vehicle frame: x = right, y = forward, z = up.
 * `slope` (rise over run, + is uphill) tilts the whole vehicle with the road.
 */
export function sunVector(sun: SunPosition, heading: number, slope = 0): Vec3 {
  const relAz = (sun.azimuth - heading) * DEG2RAD
  const el = sun.elevation * DEG2RAD
  const cosEl = Math.cos(el)
  const x = cosEl * Math.sin(relAz)
  const y = cosEl * Math.cos(relAz)
  const z = Math.sin(el)
  if (slope === 0 || z <= 0) return [x, y, z]
  const cos = 1 / Math.hypot(1, slope)
  const sin = slope * cos
  return [x, y * cos + z * sin, Math.max(LOWEST_UP, z * cos - y * sin)]
}
