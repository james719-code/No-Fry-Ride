import { sunPosition, sunVector } from './sun'
import type { Face, Sample, Seat, SeatResult, TripResult, Vec3, Vehicle } from './types'

const DEG2RAD = Math.PI / 180
const EPS = 1e-12
const HEAD_Z = 1.1
const TORSO_Z = 0.75
const LAP_Z = 0.5
const LAP_FORWARD_M = 0.3

function pointLit(
  vehicle: Vehicle,
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
): boolean {
  if (pz >= vehicle.height) return false

  const hx = vehicle.width / 2
  const hy = vehicle.length / 2
  const tRoof = (vehicle.height - pz) / dz

  let tX = Infinity
  let xFace: Face = 'right'
  if (dx > EPS) {
    tX = (hx - px) / dx
    xFace = 'right'
  } else if (dx < -EPS) {
    tX = (-hx - px) / dx
    xFace = 'left'
  }

  let tY = Infinity
  let yFace: Face = 'front'
  if (dy > EPS) {
    tY = (hy - py) / dy
    yFace = 'front'
  } else if (dy < -EPS) {
    tY = (-hy - py) / dy
    yFace = 'back'
  }

  // Exiting through the roof is always shade.
  if (tRoof <= tX && tRoof <= tY) return false

  let face: Face
  let along: number
  let z: number
  if (tX <= tY) {
    if (tX < 0) return false
    face = xFace
    along = py + tX * dy
    z = pz + tX * dz
  } else {
    if (tY < 0) return false
    face = yFace
    along = px + tY * dx
    z = pz + tY * dz
  }

  for (const o of vehicle.openings) {
    if (o.face === face && along >= o.from && along <= o.to && z >= o.bottom && z <= o.top) {
      return true
    }
  }
  return false
}

/** Fraction of the passenger's three body points (head, torso, lap) hit by direct sun. */
export function seatExposure(vehicle: Vehicle, seat: Seat, sunDir: Vec3): number {
  const [dx, dy, dz] = sunDir
  if (dz <= 0) return 0

  const facingRad = seat.facing * DEG2RAD
  const lapX = seat.x + LAP_FORWARD_M * Math.sin(facingRad)
  const lapY = seat.y + LAP_FORWARD_M * Math.cos(facingRad)

  let lit = 0
  if (pointLit(vehicle, seat.x, seat.y, HEAD_Z, dx, dy, dz)) lit++
  if (pointLit(vehicle, seat.x, seat.y, TORSO_Z, dx, dy, dz)) lit++
  if (pointLit(vehicle, lapX, lapY, LAP_Z, dx, dy, dz)) lit++
  return lit / 3
}

/** Computes per-seat sun exposure across all samples and recommends the coolest passenger seat. */
export function analyseTrip(vehicle: Vehicle, samples: Sample[], openSky?: number[]): TripResult {
  const sampleCount = samples.length
  const seatCount = vehicle.seats.length
  const seatResults: SeatResult[] = vehicle.seats.map((s) => ({
    seatId: s.id,
    sunMinutes: 0,
    weightedMinutes: 0,
    exposure: new Array<number>(sampleCount).fill(0),
  }))

  let roadMinutes = 0

  for (let i = 0; i < sampleCount; i++) {
    const sample = samples[i]
    if (sample.ferry) continue

    const minutes = sample.durationS / 60
    roadMinutes += minutes

    const sky = openSky ? (openSky[i] ?? 1) : 1
    if (sky <= 0) continue

    const sun = sunPosition(sample.timeMs, sample.lng, sample.lat)
    if (sun.elevation <= 0) continue

    // Compute the sun vector once per sample, not once per seat.
    const sunDir = sunVector(sun, sample.heading)

    for (let j = 0; j < seatCount; j++) {
      const raw = seatExposure(vehicle, vehicle.seats[j], sunDir)
      const effective = raw * sky
      if (effective > 0) {
        const sr = seatResults[j]
        sr.exposure[i] = effective
        sr.sunMinutes += minutes
        sr.weightedMinutes += effective * minutes
      }
    }
  }

  let bestSeatId = ''
  let minWeighted = Infinity
  let maxWeighted = -Infinity

  for (let j = 0; j < seatCount; j++) {
    if (vehicle.seats[j].isDriver) continue
    const sr = seatResults[j]
    if (sr.weightedMinutes < minWeighted) {
      minWeighted = sr.weightedMinutes
      bestSeatId = sr.seatId
    }
    if (sr.weightedMinutes > maxWeighted) {
      maxWeighted = sr.weightedMinutes
    }
  }

  const seatMatters =
    roadMinutes > 0 &&
    Number.isFinite(minWeighted) &&
    maxWeighted - minWeighted >= 0.05 * roadMinutes

  return {
    seats: seatResults,
    roadMinutes,
    bestSeatId,
    seatMatters,
  }
}
