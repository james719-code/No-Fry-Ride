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
export const INTRO_START_MINUTES = 6 * 60 + 30 // 6:30 AM
export const DEFAULT_MINUTES = 8 * 60 // 8:00 AM

/** Difference below which left and right sides are treated as equal. */
export const EQUAL_EXPOSURE_EPSILON = 0.05

/** Sides this sunny are not worth calling a free choice. */
const SUNNY_EXPOSURE = 0.2

export type DriveDirection = 'north' | 'south'
export type SideRecommendation = 'left' | 'right' | 'either' | 'both-sunny'
export type ExposureStep = 1 | 2 | 3 | 4 | 5

/** Planner's 5-step shade-to-sun scale (--exposure-1..5, teal in shade to orange in sun). */
export const EXPOSURE_STEP_COLORS: Record<ExposureStep, string> = {
  1: '#156E7D',
  2: '#5BA8B3',
  3: '#F5E58C',
  4: '#F0B43C',
  5: '#D97B12',
}

export interface SeatExposureEntry {
  seat: Seat
  exposure: number
  step: ExposureStep
}

export interface SkyPalette {
  phase: 'dawn' | 'morning' | 'noon' | 'afternoon' | 'sunset'
  /** Top zenith sky colour. */
  zenith: string
  /** Mid-sky gradient stop. */
  midSky: string
  /** Warm horizon colour. */
  horizon: string
  /** Directional sunlight colour. */
  sunColor: string
  /** Solar glow / corona tint around the sun disc. */
  sunGlow: string
  /** Aerial depth & height fog colour. */
  fogColor: string
  /** Hemisphere sky bounce light. */
  hemiSky: string
  /** Hemisphere ground bounce light. */
  hemiGround: string
  /** Deep sky-toned scrim backing for text contrast (>= 4.5:1 against white/cream). */
  scrimColor: string
  /** Sunlit side of procedural clouds. */
  cloudLight: string
  /** Shaded belly of procedural clouds. */
  cloudShadow: string
  /** Directional sun intensity. */
  sunIntensity: number
  /** Hemisphere ambient intensity. */
  hemiIntensity: number
  /** ACES tone mapping exposure. */
  toneExposure: number
}

export interface BusDemoState {
  minutes: number
  direction: DriveDirection
  heading: number
  sun: SunPosition
  sunDir: Vec3
  seats: SeatExposureEntry[]
  leftSeats: SeatExposureEntry[]
  rightSeats: SeatExposureEntry[]
  leftAvg: number
  rightAvg: number
  side: SideRecommendation
  timeLabel: string
  adviceLine: string
  sky: SkyPalette
}

const BUS = VEHICLES.bus

interface SkyKeyframe {
  minutes: number
  zenith: string
  midSky: string
  horizon: string
  sunColor: string
  sunGlow: string
  fogColor: string
  hemiSky: string
  hemiGround: string
  scrimColor: string
  cloudLight: string
  cloudShadow: string
  sunIntensity: number
  hemiIntensity: number
  toneExposure: number
}

const SKY_KEYFRAMES: readonly SkyKeyframe[] = [
  // 6:00 AM — tropical dawn: deep plum-indigo zenith, coral-peach horizon
  {
    minutes: 360,
    zenith: '#1B2D5E',
    midSky: '#7A5980',
    horizon: '#F6A876',
    sunColor: '#FFB36B',
    sunGlow: '#FFD39A',
    fogColor: '#E8A886',
    hemiSky: '#F2B89A',
    hemiGround: '#3E4A2E',
    scrimColor: '#131D3B',
    cloudLight: '#FFCCA0',
    cloudShadow: '#644A72',
    sunIntensity: 1.9,
    hemiIntensity: 0.72,
    toneExposure: 1.08,
  },
  // 6:30 AM — golden peach sunrise
  {
    minutes: 390,
    zenith: '#1E4688',
    midSky: '#7A8BC2',
    horizon: '#FFC28A',
    sunColor: '#FFC478',
    sunGlow: '#FFE1A8',
    fogColor: '#ECC19B',
    hemiSky: '#F6CFAF',
    hemiGround: '#4A5D30',
    scrimColor: '#13274D',
    cloudLight: '#FFE0B8',
    cloudShadow: '#6D6D94',
    sunIntensity: 2.55,
    hemiIntensity: 0.85,
    toneExposure: 1.1,
  },
  // 8:00 AM — warm saturated tropical morning (clear cerulean + sunlit warmth)
  {
    minutes: 480,
    zenith: '#1462C4',
    midSky: '#4DA6EE',
    horizon: '#F6E6C6',
    sunColor: '#FFF0C2',
    sunGlow: '#FFE8A8',
    fogColor: '#D6E8F2',
    hemiSky: '#A8D8FC',
    hemiGround: '#6B883C',
    scrimColor: '#0E3369',
    cloudLight: '#FFFDF4',
    cloudShadow: '#8CB4DB',
    sunIntensity: 3.45,
    hemiIntensity: 1.22,
    toneExposure: 1.14,
  },
  // 10:30 AM — vibrant high tropical day
  {
    minutes: 630,
    zenith: '#0E5AC0',
    midSky: '#3A98EC',
    horizon: '#CCE8FA',
    sunColor: '#FFF7DF',
    sunGlow: '#FFF9DF',
    fogColor: '#C2E3F7',
    hemiSky: '#9CD4FC',
    hemiGround: '#6E8E3E',
    scrimColor: '#0D2F64',
    cloudLight: '#FFFFFF',
    cloudShadow: '#8AB2D9',
    sunIntensity: 3.65,
    hemiIntensity: 1.28,
    toneExposure: 1.12,
  },
  // 12:00 PM — high cobalt noon
  {
    minutes: 720,
    zenith: '#0B53B6',
    midSky: '#3290E8',
    horizon: '#C2E3FA',
    sunColor: '#FFFBF0',
    sunGlow: '#FFFFF0',
    fogColor: '#BAE0F6',
    hemiSky: '#96D0FA',
    hemiGround: '#709040',
    scrimColor: '#0B2C5E',
    cloudLight: '#FFFFFF',
    cloudShadow: '#84AFD8',
    sunIntensity: 3.75,
    hemiIntensity: 1.32,
    toneExposure: 1.1,
  },
  // 3:00 PM — warm tropical afternoon
  {
    minutes: 900,
    zenith: '#1655AA',
    midSky: '#4990D6',
    horizon: '#DFDFCC',
    sunColor: '#FFE8B8',
    sunGlow: '#FFF0C6',
    fogColor: '#C9D8DB',
    hemiSky: '#A6CBE8',
    hemiGround: '#5D6E33',
    scrimColor: '#103060',
    cloudLight: '#FFF7E4',
    cloudShadow: '#7A96BA',
    sunIntensity: 3.1,
    hemiIntensity: 0.98,
    toneExposure: 1.1,
  },
  // 5:00 PM — deep gold & violet dusk
  {
    minutes: 1020,
    zenith: '#27265E',
    midSky: '#8D4D7C',
    horizon: '#F79D4C',
    sunColor: '#FFA14A',
    sunGlow: '#FFD078',
    fogColor: '#DE8F63',
    hemiSky: '#D88D88',
    hemiGround: '#4B4429',
    scrimColor: '#19193D',
    cloudLight: '#FFB96E',
    cloudShadow: '#543A68',
    sunIntensity: 2.45,
    hemiIntensity: 0.78,
    toneExposure: 1.12,
  },
  // 6:00 PM — rich amber-violet sunset twilight
  {
    minutes: 1080,
    zenith: '#1A1742',
    midSky: '#682D63',
    horizon: '#E86E3C',
    sunColor: '#FF7D38',
    sunGlow: '#FFB85C',
    fogColor: '#B56358',
    hemiSky: '#A86274',
    hemiGround: '#322D24',
    scrimColor: '#121030',
    cloudLight: '#FF9757',
    cloudShadow: '#3D2652',
    sunIntensity: 1.55,
    hemiIntensity: 0.58,
    toneExposure: 1.06,
  },
]

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function toHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

function lerpHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseHex(a)
  const [br, bg, bb] = parseHex(b)
  return toHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t)
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** Clamps minutes to the 6:00 AM – 6:00 PM range. */
export function clampMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_MINUTES
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(minutes)))
}

/** Parses an optional `?t=<hours>` query param (e.g. `?t=6.5`, `?t=12`, `?t=17`) into clamped minutes. */
export function parseTimeQueryParam(search: string): number | null {
  if (!search) return null
  const params = new URLSearchParams(search)
  const raw = params.get('t')
  if (raw === null || raw.trim() === '') return null
  const hours = Number(raw)
  if (!Number.isFinite(hours)) return null
  return clampMinutes(hours * 60)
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

/** Maps a 0..1 seat exposure fraction onto the planner's 5-step scale (1 = shade, 5 = full sun). */
export function exposureStepIndex(exposure: number): ExposureStep {
  if (!Number.isFinite(exposure) || exposure <= 0.05) return 1
  if (exposure <= 0.25) return 2
  if (exposure <= 0.5) return 3
  if (exposure <= 0.75) return 4
  return 5
}

/** Maps a 0..1 seat exposure fraction onto `--exposure-1..5` (teal in shade to orange in sun). */
export function exposureSeatColor(exposure: number): string {
  return EXPOSURE_STEP_COLORS[exposureStepIndex(exposure)]
}

/** Converts vehicle-frame sun vector [right, forward, up] to Three.js world [right, up, -forward]. */
export function sunDirectionThree(sunDir: Vec3): [number, number, number] {
  return [sunDir[0], sunDir[2], -sunDir[1]]
}

/** Smoothly interpolated tropical sky & lighting palette across 6:00 AM – 6:00 PM. */
export function skyPaletteForMinutes(minutes: number): SkyPalette {
  const m = clampMinutes(minutes)

  let phase: SkyPalette['phase'] = 'morning'
  if (m < 7 * 60 + 15) phase = 'dawn'
  else if (m < 10 * 60 + 15) phase = 'morning'
  else if (m < 14 * 60 + 15) phase = 'noon'
  else if (m < 16 * 60 + 30) phase = 'afternoon'
  else phase = 'sunset'

  let k0 = SKY_KEYFRAMES[0]
  let k1 = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1]
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
    if (m >= SKY_KEYFRAMES[i].minutes && m <= SKY_KEYFRAMES[i + 1].minutes) {
      k0 = SKY_KEYFRAMES[i]
      k1 = SKY_KEYFRAMES[i + 1]
      break
    }
  }

  const span = Math.max(1, k1.minutes - k0.minutes)
  const rawT = Math.max(0, Math.min(1, (m - k0.minutes) / span))
  // Smoothstep for gentle atmospheric transitions
  const t = rawT * rawT * (3 - 2 * rawT)

  return {
    phase,
    zenith: lerpHex(k0.zenith, k1.zenith, t),
    midSky: lerpHex(k0.midSky, k1.midSky, t),
    horizon: lerpHex(k0.horizon, k1.horizon, t),
    sunColor: lerpHex(k0.sunColor, k1.sunColor, t),
    sunGlow: lerpHex(k0.sunGlow, k1.sunGlow, t),
    fogColor: lerpHex(k0.fogColor, k1.fogColor, t),
    hemiSky: lerpHex(k0.hemiSky, k1.hemiSky, t),
    hemiGround: lerpHex(k0.hemiGround, k1.hemiGround, t),
    scrimColor: lerpHex(k0.scrimColor, k1.scrimColor, t),
    cloudLight: lerpHex(k0.cloudLight, k1.cloudLight, t),
    cloudShadow: lerpHex(k0.cloudShadow, k1.cloudShadow, t),
    sunIntensity: lerpNum(k0.sunIntensity, k1.sunIntensity, t),
    hemiIntensity: lerpNum(k0.hemiIntensity, k1.hemiIntensity, t),
    toneExposure: lerpNum(k0.toneExposure, k1.toneExposure, t),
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
  if (side === 'both-sunny') {
    return `${timeLabel}, driving ${direction}: low sun reaches both sides.`
  }
  return `${timeLabel}, driving ${direction}: sit on the ${side}.`
}

/** Computes real provincial bus seat exposures and side advice for Naga on 21 March. */
export function evaluateBusDemo(
  minutes: number,
  direction: DriveDirection,
): BusDemoState {
  const clamped = clampMinutes(minutes)
  const heading = direction === 'north' ? 0 : 180
  const timeMs = nagaMarch21Ms(clamped)
  const sun = sunPosition(timeMs, NAGA_LNG, NAGA_LAT)
  const sunDir = sunVector(sun, heading)

  const seats: SeatExposureEntry[] = BUS.seats.map((seat) => {
    const exposure = seatExposure(BUS, seat, sunDir)
    return {
      seat,
      exposure,
      step: exposureStepIndex(exposure),
    }
  })

  const leftSeats = seats.filter((entry) => !entry.seat.isDriver && entry.seat.x < 0)
  const rightSeats = seats.filter((entry) => !entry.seat.isDriver && entry.seat.x > 0)

  const leftAvg =
    leftSeats.reduce((sum, item) => sum + item.exposure, 0) / Math.max(1, leftSeats.length)
  const rightAvg =
    rightSeats.reduce((sum, item) => sum + item.exposure, 0) / Math.max(1, rightSeats.length)

  let side: SideRecommendation = 'either'
  if (Math.abs(leftAvg - rightAvg) >= EQUAL_EXPOSURE_EPSILON) {
    side = leftAvg < rightAvg ? 'left' : 'right'
  }
  // With a low sun a side can win on average while its window seats are the sunniest on board.
  const windowAvg = (entries: SeatExposureEntry[]) => {
    const atWindow = entries.filter((entry) => Math.abs(entry.seat.x) > 0.9)
    return atWindow.reduce((sum, entry) => sum + entry.exposure, 0) / atWindow.length
  }
  const leftWindow = windowAvg(leftSeats)
  const rightWindow = windowAvg(rightSeats)
  if (
    (side === 'left' && leftWindow > rightWindow) ||
    (side === 'right' && rightWindow > leftWindow) ||
    (side === 'either' && Math.min(leftAvg, rightAvg) > SUNNY_EXPOSURE)
  ) {
    side = 'both-sunny'
  }

  return {
    minutes: clamped,
    direction,
    heading,
    sun,
    sunDir,
    seats,
    leftSeats,
    rightSeats,
    leftAvg,
    rightAvg,
    side,
    timeLabel: formatTimeLabel(clamped),
    adviceLine: formatAdviceLine(clamped, direction, side),
    sky: skyPaletteForMinutes(clamped),
  }
}
