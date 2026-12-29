import type { VehicleId } from '@/core/types'

export interface PopularTrip {
  id: string
  from: string
  to: string
  vehicle: VehicleId
  vehicleLabel: string
  corridor: string
  tone: 'cobalt' | 'mango' | 'chili' | 'leaf'
}

/**
 * Four popular Bicol trips. Place names match data/source/places.json
 * and data/source/municipalities.json verbatim.
 */
export const POPULAR_TRIPS: readonly PopularTrip[] = [
  {
    id: 'naga-legazpi',
    from: 'Naga City',
    to: 'Legazpi City',
    vehicle: 'bus',
    vehicleLabel: 'Provincial Bus',
    corridor: 'Camarines Sur to Albay',
    tone: 'cobalt',
  },
  {
    id: 'daet-naga',
    from: 'Daet',
    to: 'Naga City',
    vehicle: 'van',
    vehicleLabel: 'Commuter Van',
    corridor: 'Camarines Norte to Camarines Sur',
    tone: 'mango',
  },
  {
    id: 'legazpi-sorsogon',
    from: 'Legazpi City',
    to: 'Sorsogon City',
    vehicle: 'jeepney',
    vehicleLabel: 'Jeepney',
    corridor: 'Albay to Sorsogon',
    tone: 'chili',
  },
  {
    id: 'naga-caramoan',
    from: 'Naga City',
    to: 'Caramoan',
    vehicle: 'bus',
    vehicleLabel: 'Provincial Bus',
    corridor: 'Florencia and MRR',
    tone: 'leaf',
  },
] as const

/** Builds the URL-encoded planner link for a trip. */
export function buildTripUrl(trip: Pick<PopularTrip, 'from' | 'to' | 'vehicle'>): string {
  const from = encodeURIComponent(trip.from)
  const to = encodeURIComponent(trip.to)
  const vehicle = encodeURIComponent(trip.vehicle)
  return `/plan/?from=${from}&to=${to}&vehicle=${vehicle}`
}
