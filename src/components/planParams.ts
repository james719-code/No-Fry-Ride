import type { Place } from '@/core/api'
import type { VehicleId } from '@/core/types'
import { PH_OFFSET_MS } from '@/hooks/phTime'

const VALID_VEHICLES = new Set<VehicleId>(['car', 'van', 'jeepney', 'bus', 'walk'])

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

const VEHICLE_SHORT_NAMES: Record<VehicleId, string> = {
  car: 'Car',
  van: 'Van',
  jeepney: 'Jeepney',
  bus: 'Bus',
  walk: 'Walk',
}

function normalizePlaceName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function matchExactPlace(places: Place[], query: string): Place | null {
  const target = normalizePlaceName(query)
  if (!target) return null

  // 1. Exact place name match first (places are pre-sorted by rank).
  for (const place of places) {
    if (normalizePlaceName(place.name) === target) {
      return place
    }
  }

  // 2. Exact town name match ignoring trailing "City" (e.g. "Naga" -> "Naga City").
  const withCity = `${target} city`
  for (const place of places) {
    if (
      place.kind.toLowerCase() === 'city' &&
      normalizePlaceName(place.name) === withCity
    ) {
      return place
    }
  }

  return null
}

export interface ParsedPlanParams {
  from: Place | null
  to: Place | null
  vehicleId: VehicleId | null
}

/**
 * Reads `?from=...&to=...&vehicle=...` against loaded places.
 * Matches exact town/place names first and ignores unknown names or vehicles.
 */
export function parsePlanParams(
  search: string,
  places: Place[],
): ParsedPlanParams {
  const params = new URLSearchParams(search)
  const rawFrom = params.get('from') ?? ''
  const rawTo = params.get('to') ?? ''
  const rawVehicle = (params.get('vehicle') ?? '').trim().toLowerCase()

  const vehicleId = VALID_VEHICLES.has(rawVehicle as VehicleId)
    ? (rawVehicle as VehicleId)
    : null

  return {
    from: rawFrom ? matchExactPlace(places, rawFrom) : null,
    to: rawTo ? matchExactPlace(places, rawTo) : null,
    vehicleId,
  }
}

export function trafficLabel(traffic: number): string {
  if (traffic < 1.2) return 'light traffic'
  if (traffic < 1.7) return 'moderate traffic'
  return 'heavy traffic'
}

/**
 * Formats e.g. `Tue 29 Dec, 7:30 AM · Bus · light traffic` in Philippine time (UTC+8).
 */
export function formatTripSummaryMeta(
  departMs: number,
  vehicleId: VehicleId,
  traffic: number,
): string {
  const shifted = new Date(departMs + PH_OFFSET_MS)
  const weekday = WEEKDAYS[shifted.getUTCDay()]
  const day = shifted.getUTCDate()
  const month = MONTHS[shifted.getUTCMonth()]
  const hours24 = shifted.getUTCHours()
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0')
  const period = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12

  return `${weekday} ${day} ${month}, ${hours12}:${minutes} ${period} · ${VEHICLE_SHORT_NAMES[vehicleId]}${vehicleId === 'walk' ? '' : ` · ${trafficLabel(traffic)}`}`
}
