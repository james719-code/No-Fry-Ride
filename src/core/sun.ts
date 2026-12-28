import { getPosition } from 'suncalc'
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

/** Unit vector toward the sun in the vehicle frame: x = right, y = forward, z = up. */
export function sunVector(sun: SunPosition, heading: number): Vec3 {
  const relAz = (sun.azimuth - heading) * DEG2RAD
  const el = sun.elevation * DEG2RAD
  const cosEl = Math.cos(el)
  return [cosEl * Math.sin(relAz), cosEl * Math.cos(relAz), Math.sin(el)]
}
