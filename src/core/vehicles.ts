import type { Opening, Seat, RideId, Vehicle, VehicleId } from './types'

function sidePair(from: number, to: number, bottom: number, top: number): Opening[] {
  return [
    { face: 'left', from, to, bottom, top },
    { face: 'right', from, to, bottom, top },
  ]
}

const car: Vehicle = {
  id: 'car',
  label: 'Sedan',
  width: 1.5,
  length: 2.6,
  height: 1.35,
  openings: [
    { face: 'front', from: -0.68, to: 0.68, bottom: 0.72, top: 1.28 },
    { face: 'back', from: -0.62, to: 0.62, bottom: 0.78, top: 1.25 },
    ...sidePair(0.08, 1.05, 0.7, 1.25),
    ...sidePair(-1.0, -0.08, 0.72, 1.24),
  ],
  seats: [
    { id: '1A', label: 'Driver', x: -0.42, y: 0.45, facing: 0, isDriver: true },
    { id: '1B', label: 'Front passenger', x: 0.42, y: 0.45, facing: 0 },
    { id: '2A', label: 'Back row, left window', x: -0.42, y: -0.55, facing: 0 },
    { id: '2B', label: 'Back row, middle', x: 0, y: -0.55, facing: 0 },
    { id: '2C', label: 'Back row, right window', x: 0.42, y: -0.55, facing: 0 },
  ],
}

const vanSeats: Seat[] = [
  { id: '1A', label: 'Driver', x: -0.52, y: 1.6, facing: 0, isDriver: true },
  { id: '1B', label: 'Front passenger', x: 0.52, y: 1.6, facing: 0 },
]
const vanRowYs = [0.8, 0, -0.8, -1.6]
for (let i = 0; i < vanRowYs.length; i++) {
  const row = i + 2
  const y = vanRowYs[i]
  vanSeats.push(
    { id: `${row}A`, label: `Row ${row}, left window`, x: -0.52, y, facing: 0 },
    { id: `${row}B`, label: `Row ${row}, middle`, x: 0, y, facing: 0 },
    { id: `${row}C`, label: `Row ${row}, right window`, x: 0.52, y, facing: 0 },
  )
}

const van: Vehicle = {
  id: 'van',
  label: 'Commuter Van',
  width: 1.72,
  length: 4.4,
  height: 1.6,
  openings: [
    { face: 'front', from: -0.78, to: 0.78, bottom: 0.78, top: 1.5 },
    { face: 'back', from: -0.7, to: 0.7, bottom: 0.85, top: 1.48 },
    ...sidePair(1.15, 2.0, 0.75, 1.48),
    ...sidePair(-0.4, 1.05, 0.78, 1.48),
    ...sidePair(-1.95, -0.5, 0.78, 1.48),
  ],
  seats: vanSeats,
}

const jeepneySeats: Seat[] = [
  { id: '1A', label: 'Driver', x: -0.52, y: 1.9, facing: 0, isDriver: true },
  { id: '1B', label: 'Front bench, middle', x: 0, y: 1.9, facing: 0 },
  { id: '1C', label: 'Front bench, right window', x: 0.52, y: 1.9, facing: 0 },
]
const jeepBenchCount = 8
for (let i = 0; i < jeepBenchCount; i++) {
  const n = i + 1
  const y = Number((1.05 - i * 0.45).toFixed(2))
  const posNote = n === 1 ? ' (front)' : n === jeepBenchCount ? ' (back)' : ''
  jeepneySeats.push(
    { id: `L${n}`, label: `Left bench, seat ${n}${posNote}`, x: -0.62, y, facing: 90 },
    { id: `R${n}`, label: `Right bench, seat ${n}${posNote}`, x: 0.62, y, facing: 270 },
  )
}

const jeepney: Vehicle = {
  id: 'jeepney',
  label: 'Jeepney',
  width: 1.8,
  length: 5.0,
  height: 1.65,
  openings: [
    { face: 'front', from: -0.82, to: 0.82, bottom: 0.82, top: 1.52 },
    { face: 'back', from: -0.75, to: 0.75, bottom: 0.15, top: 1.55 },
    ...sidePair(1.5, 2.35, 0.78, 1.52),
    ...sidePair(-2.35, 1.35, 0.78, 1.52),
  ],
  seats: jeepneySeats,
}

// Ordinary Bicol buses seat three on the left of the aisle and two on the right, with one long
// bench across the back. (Confirmed by a local rider: three on the driver's side.)
const busSeats: Seat[] = [
  { id: 'DRV', label: 'Driver', x: -0.9, y: 5.05, facing: 0, isDriver: true },
]
for (let row = 1; row <= 10; row++) {
  const y = Number((3.85 - (row - 1) * 0.85).toFixed(2))
  busSeats.push(
    { id: `${row}A`, label: `Row ${row}, left window`, x: -0.98, y, facing: 0 },
    { id: `${row}B`, label: `Row ${row}, left middle`, x: -0.595, y, facing: 0 },
    { id: `${row}C`, label: `Row ${row}, left aisle`, x: -0.205, y, facing: 0 },
    { id: `${row}D`, label: `Row ${row}, right aisle`, x: 0.595, y, facing: 0 },
    { id: `${row}E`, label: `Row ${row}, right window`, x: 0.98, y, facing: 0 },
  )
}
const backRowY = -4.65
busSeats.push(
  { id: '11A', label: 'Back bench, left window', x: -0.98, y: backRowY, facing: 0 },
  { id: '11B', label: 'Back bench, second from left', x: -0.595, y: backRowY, facing: 0 },
  { id: '11C', label: 'Back bench, left of centre', x: -0.205, y: backRowY, facing: 0 },
  { id: '11D', label: 'Back bench, right of centre', x: 0.205, y: backRowY, facing: 0 },
  { id: '11E', label: 'Back bench, second from right', x: 0.595, y: backRowY, facing: 0 },
  { id: '11F', label: 'Back bench, right window', x: 0.98, y: backRowY, facing: 0 },
)

const busRowYs = [...new Set(busSeats.filter((s) => !s.isDriver).map((s) => s.y))]

const bus: Vehicle = {
  id: 'bus',
  label: 'Provincial Bus',
  width: 2.4,
  length: 11.4,
  height: 2.0,
  openings: [
    { face: 'front', from: -1.12, to: 1.12, bottom: 0.7, top: 1.85 },
    // Driver's window on the left; the boarding door on the right is left open.
    { face: 'left', from: 4.45, to: 5.45, bottom: 0.75, top: 1.78 },
    { face: 'right', from: 4.45, to: 5.4, bottom: 0.05, top: 1.85 },
    // One narrow sliding window per row, as on the ordinary buses of Naga, Lagonoy and Caramoan.
    ...busRowYs.flatMap((y) => sidePair(y - 0.38, y + 0.38, 0.75, 1.78)),
  ],
  seats: busSeats,
}

/** Someone on foot, so the map and timeline can treat a walk like any other trip. */
const walk: Vehicle = {
  id: 'walk',
  label: 'On foot',
  width: 0.5,
  length: 0.4,
  height: 1.6,
  openings: [],
  seats: [{ id: 'walker', label: 'You', x: 0, y: 0, facing: 0 }],
}

export const VEHICLES: Record<RideId, Vehicle> = {
  car,
  van,
  jeepney,
  bus,
}

export const vehicleOf = (id: VehicleId): Vehicle => (id === 'walk' ? walk : VEHICLES[id])

/**
 * Road time compared with a car, allowing for stops and slower driving. Estimates, not measurements.
 * The bus is set from a local rider's 4 hours for Naga to Caramoan; the van and jeepney are fitted to
 * times in travel guides (Legazpi to Donsol: van 1.5 h, jeepney 2 h).
 */
export const ROAD_TIME_FACTOR: Record<RideId, number> = {
  car: 1,
  van: 1.5,
  jeepney: 1.7,
  bus: 1.5,
}
