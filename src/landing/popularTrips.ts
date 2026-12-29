import { asset } from '@/lib/asset'
import type { VehicleId } from '@/core/types'

export interface PopularTrip {
  id: string
  from: string
  to: string
  vehicle: VehicleId
  vehicleLabel: string
  corridor: string
  tone: 'cobalt' | 'mango' | 'chili' | 'leaf'
  image: string
  imageWidth: number
  imageHeight: number
  /** Enlarges the picture around a point so the route fills a small card. */
  crop?: { scale: number; origin: string }
  alt: string
  featured?: boolean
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
    image: asset('/landing/trip-naga-legazpi.webp'),
    imageWidth: 1500,
    imageHeight: 930,
    crop: { scale: 1.45, origin: '45% 30%' },
    alt: '3D terrain map of the bus route from Naga City to Legazpi City past Mount Mayon, coloured by direct sun and shade with the sun arc above Naga',
  },
  {
    id: 'daet-naga',
    from: 'Daet',
    to: 'Naga City',
    vehicle: 'van',
    vehicleLabel: 'Commuter Van',
    corridor: 'Camarines Norte to Camarines Sur',
    tone: 'mango',
    image: asset('/landing/trip-daet-naga.webp'),
    imageWidth: 1500,
    imageHeight: 930,
    crop: { scale: 1.7, origin: '49% 26%' },
    alt: '3D terrain map of the commuter van route from Daet to Naga City, showing sunlit orange stretches and shaded teal stretches with the sun arc above Daet',
  },
  {
    id: 'legazpi-sorsogon',
    from: 'Legazpi City',
    to: 'Sorsogon City',
    vehicle: 'jeepney',
    vehicleLabel: 'Jeepney',
    corridor: 'Albay to Sorsogon',
    tone: 'chili',
    image: asset('/landing/trip-legazpi-sorsogon.webp'),
    imageWidth: 1500,
    imageHeight: 930,
    crop: { scale: 1.35, origin: '50% 20%' },
    alt: '3D terrain map of the jeepney route from Legazpi City to Sorsogon City, curving from sunlit orange hills onto shaded teal coastal roads',
  },
  {
    id: 'naga-caramoan',
    from: 'Naga City',
    to: 'Caramoan',
    vehicle: 'bus',
    vehicleLabel: 'Provincial Bus',
    corridor: 'Florencia and MRR',
    tone: 'leaf',
    image: asset('/landing/trip-naga-caramoan.webp'),
    imageWidth: 1500,
    imageHeight: 930,
    alt: '3D terrain map of the provincial bus route from Naga City across the Caramoan peninsula, showing the sun arc over Naga and the road coloured from sun to shade',
    featured: true,
  },
] as const

/** Builds the URL-encoded planner link for a trip. */
export function buildTripUrl(trip: Pick<PopularTrip, 'from' | 'to' | 'vehicle'>): string {
  const from = encodeURIComponent(trip.from)
  const to = encodeURIComponent(trip.to)
  const vehicle = encodeURIComponent(trip.vehicle)
  return `/plan/?from=${from}&to=${to}&vehicle=${vehicle}`
}
