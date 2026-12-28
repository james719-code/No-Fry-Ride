/** Philippine Standard Time is always UTC+8, with no daylight saving time. */
export const PH_OFFSET_MS = 8 * 60 * 60 * 1000
const FIFTEEN_MIN_MS = 15 * 60 * 1000

export interface PhDateTime {
  /** Calendar date in Philippine time: YYYY-MM-DD. */
  date: string
  /** 24-hour clock time in Philippine time: HH:MM. */
  time: string
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function pad4(n: number): string {
  return String(n).padStart(4, '0')
}

/**
 * Converts a UTC epoch timestamp (ms) into Philippine wall-clock date and time.
 * Independent of the host/browser time zone.
 */
export function utcMsToPhDateTime(utcMs: number): PhDateTime {
  const shifted = new Date(utcMs + PH_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = shifted.getUTCMonth() + 1
  const day = shifted.getUTCDate()
  const hours = shifted.getUTCHours()
  const minutes = shifted.getUTCMinutes()

  return {
    date: `${pad4(year)}-${pad2(month)}-${pad2(day)}`,
    time: `${pad2(hours)}:${pad2(minutes)}`,
  }
}

/**
 * Converts a Philippine wall-clock date (`YYYY-MM-DD`) and time (`HH:MM`)
 * into a UTC epoch timestamp (ms). Returns `null` if invalid.
 * Independent of the host/browser time zone.
 */
export function phDateTimeToUtcMs(date: string, time: string): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time.trim())
  if (!dateMatch || !timeMatch) return null

  const year = Number(dateMatch[1])
  const month = Number(dateMatch[2])
  const day = Number(dateMatch[3])
  const hours = Number(timeMatch[1])
  const minutes = Number(timeMatch[2])
  const seconds = timeMatch[3] ? Number(timeMatch[3]) : 0

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null
  }

  const shiftedUtc = Date.UTC(year, month - 1, day, hours, minutes, seconds, 0)
  const check = new Date(shiftedUtc)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null
  }

  return shiftedUtc - PH_OFFSET_MS
}

/**
 * Rounds an epoch timestamp up to the next 15-minute boundary.
 * Exact 15-minute boundaries are kept as-is.
 */
export function roundUpTo15Minutes(utcMs: number): number {
  return Math.ceil(utcMs / FIFTEEN_MIN_MS) * FIFTEEN_MIN_MS
}

/** Default departure time: now rounded up to the next 15 minutes. */
export function defaultDepartureMs(nowMs = Date.now()): number {
  return roundUpTo15Minutes(nowMs)
}
