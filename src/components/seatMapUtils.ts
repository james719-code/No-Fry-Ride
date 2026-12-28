import type { Opening, Seat, Vehicle } from '@/core/types'

export type ExposureStep = 1 | 2 | 3 | 4 | 5

export type ArrowDirection = 'up' | 'down' | 'left' | 'right'

/**
 * Maps a seat's sun minutes out of total road minutes onto the 5-step
 * shade-to-sun scale (1 = full shade, 5 = full sun).
 */
export function exposureStep(
  sunMinutes: number,
  roadMinutes: number,
): ExposureStep {
  if (roadMinutes <= 0 || sunMinutes <= 0) return 1
  const ratio = Math.min(1, Math.max(0, sunMinutes / roadMinutes))
  if (ratio <= 0.05) return 1
  if (ratio <= 0.25) return 2
  if (ratio <= 0.5) return 3
  if (ratio <= 0.75) return 4
  return 5
}

/**
 * Spatial 2D keyboard navigation between selectable (non-driver) seats.
 * Coordinates use the vehicle frame: x right, y forward (up on screen).
 */
export function findNextSeat(
  seats: Seat[],
  currentId: string,
  direction: ArrowDirection,
): Seat | null {
  const selectable = seats.filter((seat) => !seat.isDriver)
  const current = selectable.find((seat) => seat.id === currentId)
  if (!current) return selectable[0] ?? null

  const EPS = 0.05
  let best: Seat | null = null
  let bestScore = Infinity

  for (const candidate of selectable) {
    if (candidate.id === current.id) continue
    const dx = candidate.x - current.x
    const dy = candidate.y - current.y

    let primary = 0
    let cross = 0

    switch (direction) {
      case 'up':
        if (dy <= EPS) continue
        primary = dy
        cross = Math.abs(dx)
        break
      case 'down':
        if (dy >= -EPS) continue
        primary = -dy
        cross = Math.abs(dx)
        break
      case 'right':
        if (dx <= EPS) continue
        primary = dx
        cross = Math.abs(dy)
        break
      case 'left':
        if (dx >= -EPS) continue
        primary = -dx
        cross = Math.abs(dy)
        break
    }

    // Strongly prefer seats aligned along the same column/row.
    const score = primary + cross * 3.5
    if (score < bestScore) {
      bestScore = score
      best = candidate
    }
  }

  return best
}

export interface WindowSegment {
  x1: number
  y1: number
  x2: number
  y2: number
  face: Opening['face']
}

export interface SeatBox {
  seat: Seat
  cx: number
  cy: number
  x: number
  y: number
  width: number
  height: number
}

export interface VehicleLayout {
  viewWidth: number
  viewHeight: number
  cabinX: number
  cabinY: number
  cabinWidth: number
  cabinHeight: number
  windows: WindowSegment[]
  seats: SeatBox[]
}

/**
 * Projects a Vehicle's physical dimensions (metres, x right, y forward)
 * into SVG coordinates with the front of the vehicle at the top.
 */
export function computeVehicleLayout(vehicle: Vehicle): VehicleLayout {
  const targetCabinWidth = 264
  const scale = targetCabinWidth / vehicle.width
  const padX = 24
  const padTop = 30
  const padBottom = 18

  const cabinWidth = vehicle.width * scale
  const cabinHeight = vehicle.length * scale
  const cabinX = padX
  const cabinY = padTop
  const viewWidth = cabinX * 2 + cabinWidth
  const viewHeight = padTop + cabinHeight + padBottom

  const toSvgX = (x: number) => cabinX + (x + vehicle.width / 2) * scale
  const toSvgY = (y: number) => cabinY + (vehicle.length / 2 - y) * scale

  // Determine generous non-overlapping seat size from actual seat spacing.
  let minPairDist = Infinity
  for (let i = 0; i < vehicle.seats.length; i++) {
    for (let j = i + 1; j < vehicle.seats.length; j++) {
      const a = vehicle.seats[i]
      const b = vehicle.seats[j]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (d > 0.01 && d < minPairDist) minPairDist = d
    }
  }
  const seatSizeM = Number.isFinite(minPairDist)
    ? Math.min(0.46, Math.max(0.32, minPairDist * 0.84))
    : 0.44
  const seatPx = seatSizeM * scale

  const seats: SeatBox[] = vehicle.seats.map((seat) => {
    const cx = toSvgX(seat.x)
    const cy = toSvgY(seat.y)
    return {
      seat,
      cx,
      cy,
      x: cx - seatPx / 2,
      y: cy - seatPx / 2,
      width: seatPx,
      height: seatPx,
    }
  })

  const windows: WindowSegment[] = vehicle.openings.map((opening) => {
    switch (opening.face) {
      case 'front':
        return {
          face: opening.face,
          x1: toSvgX(opening.from),
          y1: cabinY,
          x2: toSvgX(opening.to),
          y2: cabinY,
        }
      case 'back':
        return {
          face: opening.face,
          x1: toSvgX(opening.from),
          y1: cabinY + cabinHeight,
          x2: toSvgX(opening.to),
          y2: cabinY + cabinHeight,
        }
      case 'left':
        return {
          face: opening.face,
          x1: cabinX,
          y1: toSvgY(opening.to),
          x2: cabinX,
          y2: toSvgY(opening.from),
        }
      case 'right':
        return {
          face: opening.face,
          x1: cabinX + cabinWidth,
          y1: toSvgY(opening.to),
          x2: cabinX + cabinWidth,
          y2: toSvgY(opening.from),
        }
    }
  })

  return {
    viewWidth,
    viewHeight,
    cabinX,
    cabinY,
    cabinWidth,
    cabinHeight,
    windows,
    seats,
  }
}
