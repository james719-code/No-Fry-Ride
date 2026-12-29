import { seatExposure } from '@/core/exposure'
import { sunPosition, sunVector } from '@/core/sun'
import type { Seat, SunPosition, Vec3 } from '@/core/types'
import { VEHICLES } from '@/core/vehicles'

/** Naga City coordinates from data/source/places.json. */
export const NAGA_LNG = 123.18139
export const NAGA_LAT = 13.61917

/** Reference date: 21 March in Philippine Standard Time (UTC+8). */
export const DEMO_DATE_ISO = '2026-03-21'
export const MIN_MINUTES = 6 * 60 // 6:00 AM
export const MAX_MINUTES = 18 * 60 // 6:00 PM
export const DEFAULT_MINUTES = 8 * 60 // 8:00 AM

/** Difference below which left and right benches are treated as equal. */
export const EQUAL_EXPOSURE_EPSILON = 0.05

export type DriveDirection = 'north' | 'south'
export type SideRecommendation = 'left' | 'right' | 'either'

export interface BenchSeatExposure {
  seat: Seat
  exposure: number
}

export interface SkyPalette {
  phase: 'dawn' | 'morning' | 'noon' | 'afternoon' | 'sunset'
  /** Four flat horizontal poster sky bands from top to horizon. No gradients. */
  bands: readonly [string, string, string, string]
  /** Crisp sun disc colour. */
  sunDisc: string
  /** Crisp sun ray accent colour. */
  sunRay: string
  /** Flat lit facet colour on Mayon's sunlit slope. */
  mayonLit: string
  /** Flat shaded body colour for Mayon's cone. */
  mayonShade: string
  /** Flat far rice field band colour. */
  fieldFar: string
  /** Flat near rice field band colour. */
  fieldNear: string
}

export interface JeepneyDemoState {
  minutes: number
  direction: DriveDirection
  heading: number
  sun: SunPosition
  sunDir: Vec3
  leftSeats: BenchSeatExposure[]
  rightSeats: BenchSeatExposure[]
  frontSeats: BenchSeatExposure[]
  leftAvg: number
  rightAvg: number
  side: SideRecommendation
  timeLabel: string
  adviceLine: string
  sky: SkyPalette
}

const JEEPNEY = VEHICLES.jeepney
const LEFT_BENCH_SEATS = JEEPNEY.seats.filter((s) => s.id.startsWith('L'))
const RIGHT_BENCH_SEATS = JEEPNEY.seats.filter((s) => s.id.startsWith('R'))
const FRONT_BENCH_SEATS = JEEPNEY.seats.filter((s) => s.id.startsWith('1'))

/** Clamps minutes to the 6:00 AM – 6:00 PM range. */
export function clampMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_MINUTES
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(minutes)))
}

/** Converts minutes since midnight in PHT (UTC+8) on 21 March to UTC epoch ms. */
export function nagaMarch21Ms(minutes: number): number {
  const clamped = clampMinutes(minutes)
  const hh = Math.floor(clamped / 60)
  const mm = clamped % 60
  const hhStr = String(hh).padStart(2, '0')
  const mmStr = String(mm).padStart(2, '0')
  return Date.parse(`${DEMO_DATE_ISO}T${hhStr}:${mmStr}:00+08:00`)
}

/** Formats minutes since midnight into concise 12-hour clock copy (e.g. "8 AM", "8:30 AM", "12 PM"). */
export function formatTimeLabel(minutes: number): string {
  const clamped = clampMinutes(minutes)
  const hour24 = Math.floor(clamped / 60)
  const mm = clamped % 60
  const period = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  if (mm === 0) return `${hour12} ${period}`
  return `${hour12}:${String(mm).padStart(2, '0')} ${period}`
}

/** Returns the flat screen-printed sky band palette for a given time of day. */
export function skyPaletteForMinutes(minutes: number): SkyPalette {
  const m = clampMinutes(minutes)

  // Dawn: 6:00 AM – 7:15 AM (hibiscus pink dawn bands)
  if (m < 7 * 60 + 15) {
    return {
      phase: 'dawn',
      bands: ['#5B1A4A', '#B81F5B', '#F5B818', '#FBF4E4'],
      sunDisc: '#F5B818',
      sunRay: '#FBF4E4',
      mayonLit: '#F5B818',
      mayonShade: '#36164A',
      fieldFar: '#1E663A',
      fieldNear: '#197038',
    }
  }

  // Morning: 7:15 AM – 10:15 AM (bright cobalt rising sky)
  if (m < 10 * 60 + 15) {
    return {
      phase: 'morning',
      bands: ['#1741A8', '#2458CC', '#6BA4E8', '#FBF4E4'],
      sunDisc: '#F5B818',
      sunRay: '#FBF4E4',
      mayonLit: '#7BB6F0',
      mayonShade: '#13317D',
      fieldFar: '#278747',
      fieldNear: '#197038',
    }
  }

  // Cobalt Noon: 10:15 AM – 2:15 PM (full-strength cobalt bands)
  if (m < 14 * 60 + 15) {
    return {
      phase: 'noon',
      bands: ['#123694', '#1741A8', '#2B62D6', '#7BB6F0'],
      sunDisc: '#F5B818',
      sunRay: '#FBF4E4',
      mayonLit: '#4B82E6',
      mayonShade: '#12307A',
      fieldFar: '#2B8E4A',
      fieldNear: '#197038',
    }
  }

  // Afternoon: 2:15 PM – 4:30 PM (cobalt warming to mango horizon)
  if (m < 16 * 60 + 30) {
    return {
      phase: 'afternoon',
      bands: ['#1741A8', '#2857BF', '#F5B818', '#FBF4E4'],
      sunDisc: '#F5B818',
      sunRay: '#FBF4E4',
      mayonLit: '#F5B818',
      mayonShade: '#15317A',
      fieldFar: '#267D42',
      fieldNear: '#197038',
    }
  }

  // Hot Sunset: 4:30 PM – 6:00 PM (deep hibiscus + chili red + mango)
  return {
    phase: 'sunset',
    bands: ['#36164A', '#9E1B4F', '#C42020', '#F5B818'],
    sunDisc: '#F5B818',
    sunRay: '#FBF4E4',
    mayonLit: '#C42020',
    mayonShade: '#1E153D',
    fieldFar: '#16542F',
    fieldNear: '#124628',
  }
}

/** Formats the short live advice sentence for the current time and heading. */
export function formatAdviceLine(
  minutes: number,
  direction: DriveDirection,
  side: SideRecommendation,
): string {
  const timeLabel = formatTimeLabel(minutes)
  if (side === 'either') {
    return `${timeLabel}, driving ${direction}: either side.`
  }
  return `${timeLabel}, driving ${direction}: sit on the ${side}.`
}

/** Computes real jeepney seat exposures and bench advice for Naga on 21 March. */
export function evaluateJeepneyDemo(
  minutes: number,
  direction: DriveDirection,
): JeepneyDemoState {
  const clamped = clampMinutes(minutes)
  const heading = direction === 'north' ? 0 : 180
  const timeMs = nagaMarch21Ms(clamped)
  const sun = sunPosition(timeMs, NAGA_LNG, NAGA_LAT)
  const sunDir = sunVector(sun, heading)

  const leftSeats: BenchSeatExposure[] = LEFT_BENCH_SEATS.map((seat) => ({
    seat,
    exposure: seatExposure(JEEPNEY, seat, sunDir),
  }))

  const rightSeats: BenchSeatExposure[] = RIGHT_BENCH_SEATS.map((seat) => ({
    seat,
    exposure: seatExposure(JEEPNEY, seat, sunDir),
  }))

  const frontSeats: BenchSeatExposure[] = FRONT_BENCH_SEATS.map((seat) => ({
    seat,
    exposure: seatExposure(JEEPNEY, seat, sunDir),
  }))

  const leftAvg =
    leftSeats.reduce((sum, item) => sum + item.exposure, 0) / leftSeats.length
  const rightAvg =
    rightSeats.reduce((sum, item) => sum + item.exposure, 0) / rightSeats.length

  let side: SideRecommendation = 'either'
  if (Math.abs(leftAvg - rightAvg) >= EQUAL_EXPOSURE_EPSILON) {
    side = leftAvg < rightAvg ? 'left' : 'right'
  }

  return {
    minutes: clamped,
    direction,
    heading,
    sun,
    sunDir,
    leftSeats,
    rightSeats,
    frontSeats,
    leftAvg,
    rightAvg,
    side,
    timeLabel: formatTimeLabel(clamped),
    adviceLine: formatAdviceLine(clamped, direction, side),
    sky: skyPaletteForMinutes(clamped),
  }
}

/** Maps a seat's 0..1 exposure to a crisp flat screen-print colour (cool shade to hot sun). */
export function exposureSeatColor(exposure: number): string {
  if (exposure <= 0.01) return '#1741A8' // full shade (cobalt)
  if (exposure <= 0.4) return '#2F7D8C' // mostly shade (cool teal)
  if (exposure <= 0.7) return '#F5B818' // partial sun (mango yellow)
  return '#C42020' // direct sun (chili red)
}
