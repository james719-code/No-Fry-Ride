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

/** Unit vector toward the sun in the vehicle frame: x = right, y = forward, z = up. */
export function sunVector(sun: SunPosition, heading: number): Vec3 {
  const relAz = (sun.azimuth - heading) * DEG2RAD
  const el = sun.elevation * DEG2RAD
  const cosEl = Math.cos(el)
  return [cosEl * Math.sin(relAz), cosEl * Math.cos(relAz), Math.sin(el)]
}
