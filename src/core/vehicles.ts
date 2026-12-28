import type { Opening, Seat, Vehicle, VehicleId } from './types'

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

const busSeats: Seat[] = [
  { id: 'DRV', label: 'Driver', x: -0.9, y: 5.05, facing: 0, isDriver: true },
]
for (let row = 1; row <= 10; row++) {
  const y = Number((3.85 - (row - 1) * 0.85).toFixed(2))
  busSeats.push(
    { id: `${row}A`, label: `Row ${row}, left window`, x: -0.9, y, facing: 0 },
    { id: `${row}B`, label: `Row ${row}, left aisle`, x: -0.42, y, facing: 0 },
    { id: `${row}C`, label: `Row ${row}, right aisle`, x: 0.42, y, facing: 0 },
    { id: `${row}D`, label: `Row ${row}, right window`, x: 0.9, y, facing: 0 },
  )
}
const backRowY = -4.65
busSeats.push(
  { id: '11A', label: 'Row 11, left window', x: -0.9, y: backRowY, facing: 0 },
  { id: '11B', label: 'Row 11, left middle', x: -0.45, y: backRowY, facing: 0 },
  { id: '11C', label: 'Row 11, centre', x: 0, y: backRowY, facing: 0 },
  { id: '11D', label: 'Row 11, right middle', x: 0.45, y: backRowY, facing: 0 },
  { id: '11E', label: 'Row 11, right window', x: 0.9, y: backRowY, facing: 0 },
)

const bus: Vehicle = {
  id: 'bus',
  label: 'Provincial Bus',
  width: 2.4,
  length: 11.4,
  height: 2.0,
  openings: [
    { face: 'front', from: -1.12, to: 1.12, bottom: 0.7, top: 1.85 },
    ...sidePair(3.8, 5.45, 0.75, 1.78),
    ...sidePair(2.0, 3.7, 0.75, 1.78),
    ...sidePair(0.2, 1.9, 0.75, 1.78),
    ...sidePair(-1.6, 0.1, 0.75, 1.78),
    ...sidePair(-3.4, -1.7, 0.75, 1.78),
    ...sidePair(-5.2, -3.5, 0.75, 1.78),
  ],
  seats: busSeats,
}

export const VEHICLES: Record<VehicleId, Vehicle> = {
  car,
  van,
  jeepney,
  bus,
}
