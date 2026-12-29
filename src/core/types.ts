/** [longitude, latitude] in degrees. */
export type LngLat = [number, number]

/** Unit vector or point in the vehicle frame: x = right, y = forward, z = up. Metres. */
export type Vec3 = [number, number, number]

export interface Route {
  coords: LngLat[]
  /** Seconds for each segment; length is coords.length - 1. */
  durations: number[]
  /** True for segments travelled on a ferry; same length as durations. */
  ferry: boolean[]
  distanceM: number
  durationS: number
  /** Road height in metres at each coordinate, when known. */
  heights?: number[]
}

export interface Sample {
  lng: number
  lat: number
  /** Direction of travel, degrees clockwise from north, 0 <= heading < 360. */
  heading: number
  /** UTC epoch milliseconds at the middle of this sample. */
  timeMs: number
  /** How long this sample lasts, in seconds, after the traffic factor. */
  durationS: number
  /** Metres from the start of the route to the middle of this sample. */
  distanceM: number
  ferry: boolean
  /** Share of the sun that clears the mountains, 0..1. Left out means open sky. */
  openSky?: number
  /** On foot: how much sun reaches the walker past buildings, trees and mountains, 0 to 1. */
  lit?: number
  /** How steeply the road climbs ahead, as rise over run; negative is downhill. Left out means level. */
  slope?: number
}

export interface SunPosition {
  /** Degrees clockwise from north. */
  azimuth: number
  /** Degrees above the horizon; negative at night. */
  elevation: number
}

export type Face = 'left' | 'right' | 'front' | 'back'

/** A glass or open window: a rectangle on one face of the cabin box. */
export interface Opening {
  face: Face
  /** Extent along the face: y for left/right, x for front/back. from < to. */
  from: number
  to: number
  /** Heights above the cabin floor. */
  bottom: number
  top: number
}

export interface Seat {
  id: string
  label: string
  /** Seat centre in the cabin. x = 0 is the centre line, y = 0 the cabin middle. */
  x: number
  y: number
  /** Direction the passenger faces relative to the vehicle: 0 forward, 90 right, 270 left. */
  facing: number
  isDriver?: boolean
}

export type RideId = 'car' | 'van' | 'jeepney' | 'bus'
/** How someone travels: in a vehicle, or on foot. */
export type VehicleId = RideId | 'walk'

export interface Vehicle {
  id: VehicleId
  label: string
  /** The cabin is the box |x| <= width/2, |y| <= length/2, 0 <= z <= height. */
  width: number
  length: number
  height: number
  openings: Opening[]
  seats: Seat[]
}

export interface SeatResult {
  seatId: string
  /** Minutes in which any part of the passenger is in the sun. */
  sunMinutes: number
  /** Minutes weighted by how much of the passenger is lit. Used for ranking. */
  weightedMinutes: number
  /** Exposure 0..1 for each sample, in order. Always 0 on ferries and at night. */
  exposure: number[]
}

export interface TripResult {
  seats: SeatResult[]
  /** Road minutes only; ferry time is left out. */
  roadMinutes: number
  /** Non-driver seat with the lowest weightedMinutes. */
  bestSeatId: string
  /** False when the best and worst passenger seats differ by under 5% of roadMinutes. */
  seatMatters: boolean
}
