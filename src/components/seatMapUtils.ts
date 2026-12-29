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

export interface DoorSegment {
  x: number
  y1: number
  y2: number
}

export interface SeatBox {
  seat: Seat
  cx: number
  cy: number
  width: number
  height: number
  hitWidth: number
  hitHeight: number
}

export interface VehicleLayout {
  viewWidth: number
  viewHeight: number
  cabinX: number
  cabinY: number
  cabinWidth: number
  cabinHeight: number
  hasOpenBack: boolean
  openBackX1: number
  openBackX2: number
  door: DoorSegment | null
  windows: WindowSegment[]
  seats: SeatBox[]
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

/**
 * Generates an SVG path for a top-down seat centered at (0, 0), facing up (-y):
 * rounded backrest at the bottom (+y), slightly narrower front cushion at the top (-y).
 */
export function seatShapePath(width: number, height: number): string {
  const hw = width / 2
  const hh = height / 2
  const frontHw = hw * 0.88
  const frontR = Math.min(5, frontHw * 0.35)
  const backR = Math.min(9, hw * 0.45)

  return [
    `M ${(-frontHw + frontR).toFixed(1)} ${(-hh).toFixed(1)}`,
    `L ${(frontHw - frontR).toFixed(1)} ${(-hh).toFixed(1)}`,
    `Q ${frontHw.toFixed(1)} ${(-hh).toFixed(1)} ${frontHw.toFixed(1)} ${(-hh + frontR).toFixed(1)}`,
    `L ${hw.toFixed(1)} ${(hh - backR).toFixed(1)}`,
    `Q ${hw.toFixed(1)} ${hh.toFixed(1)} ${(hw - backR).toFixed(1)} ${hh.toFixed(1)}`,
    `L ${(-hw + backR).toFixed(1)} ${hh.toFixed(1)}`,
    `Q ${(-hw).toFixed(1)} ${hh.toFixed(1)} ${(-hw).toFixed(1)} ${(hh - backR).toFixed(1)}`,
    `L ${(-frontHw).toFixed(1)} ${(-hh + frontR).toFixed(1)}`,
    `Q ${(-frontHw).toFixed(1)} ${(-hh).toFixed(1)} ${(-frontHw + frontR).toFixed(1)} ${(-hh).toFixed(1)}`,
    'Z',
  ].join(' ')
}

/**
 * Projects a Vehicle's physical dimensions (metres, x right, y forward)
 * into a compact SVG layout with squeezed longitudinal spacing (~8 px between rows),
 * front at the top, windscreen/bonnet room, and phone-friendly touch targets.
 */
export function computeVehicleLayout(vehicle: Vehicle): VehicleLayout {
  const viewWidth = 280
  const padX = 24
  const padTop = 26
  const padBottom = 18
  const cabinWidth = viewWidth - padX * 2
  const scaleX = cabinWidth / vehicle.width

  // Find distinct row y positions (front to back)
  const rowYs: number[] = []
  const sortedYs = [...vehicle.seats]
    .map((s) => s.y)
    .sort((a, b) => b - a)
  for (const y of sortedYs) {
    if (rowYs.length === 0 || Math.abs(rowYs[rowYs.length - 1] - y) > 0.15) {
      rowYs.push(y)
    }
  }

  const rowDiffs: number[] = []
  for (let i = 1; i < rowYs.length; i++) {
    rowDiffs.push(rowYs[i - 1] - rowYs[i])
  }
  const rowPitchM = rowDiffs.length > 0 ? median(rowDiffs) : 0.85

  // Find tightest horizontal spacing within the same row
  let minSameRowDx = Infinity
  for (let i = 0; i < vehicle.seats.length; i++) {
    for (let j = i + 1; j < vehicle.seats.length; j++) {
      const a = vehicle.seats[i]
      const b = vehicle.seats[j]
      if (Math.abs(a.y - b.y) <= 0.15) {
        const dx = Math.abs(a.x - b.x)
        if (dx > 0.05 && dx < minSameRowDx) minSameRowDx = dx
      }
    }
  }
  const minDxPx = Number.isFinite(minSameRowDx) ? minSameRowDx * scaleX : 54

  const seatW = Math.min(48, Math.max(34, Math.floor(minDxPx - 5)))
  const seatH =
    rowYs.length >= 8 ? 31 : rowYs.length >= 4 ? 38 : 44

  // Squeeze vertical scale so rows sit ~8 px apart, aiming ~520px for a bus and ~260px for a car.
  const targetRowPitchPx = seatH + 8
  let scaleY =
    rowPitchM > 0.05 ? targetRowPitchPx / rowPitchM : scaleX

  if (vehicle.length <= 3.2) {
    scaleY = Math.max(scaleY, 210 / vehicle.length)
  } else if (vehicle.length >= 8) {
    scaleY = Math.min(scaleY, 505 / vehicle.length)
  }

  const cabinHeight = Math.round(vehicle.length * scaleY)
  const cabinX = padX
  const cabinY = padTop
  const viewHeight = padTop + cabinHeight + padBottom

  const toSvgX = (x: number) => cabinX + (x + vehicle.width / 2) * scaleX
  const toSvgY = (y: number) => cabinY + (vehicle.length / 2 - y) * scaleY

  const seats: SeatBox[] = vehicle.seats.map((seat) => {
    const cx = toSvgX(seat.x)
    const cy = toSvgY(seat.y)
    const facing = ((seat.facing % 360) + 360) % 360
    const isSideways =
      (facing >= 45 && facing < 135) || (facing >= 225 && facing < 315)

    // Keep sideways bench seats compact along the bench length so rows keep ~8px gap.
    const width = isSideways ? Math.min(seatW, 38) : seatW
    const height = isSideways ? seatH : seatH

    // Ensure >= 38 SVG units hit area -> >= 44 px on 375 px phone screens.
    const hitWidth = Math.max(width, 38)
    const hitHeight = Math.max(height, 37)

    return {
      seat,
      cx,
      cy,
      width,
      height,
      hitWidth,
      hitHeight,
    }
  })

  const backOpening = vehicle.openings.find(
    (o) => o.face === 'back' && o.bottom < 0.4,
  )
  const hasOpenBack = vehicle.id === 'jeepney' || Boolean(backOpening)
  const openBackX1 = backOpening
    ? toSvgX(backOpening.from)
    : cabinX + cabinWidth * 0.22
  const openBackX2 = backOpening
    ? toSvgX(backOpening.to)
    : cabinX + cabinWidth * 0.78

  let door: DoorSegment | null = null
  if (vehicle.id === 'bus') {
    const topY = toSvgY(Math.min(vehicle.length / 2 - 0.35, 5.25))
    const botY = toSvgY(Math.min(vehicle.length / 2 - 1.25, 4.35))
    door = { x: cabinX + cabinWidth, y1: topY, y2: botY }
  } else if (vehicle.id === 'van') {
    const topY = toSvgY(1.05)
    const botY = toSvgY(-0.35)
    door = { x: cabinX + cabinWidth, y1: topY, y2: botY }
  }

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
    hasOpenBack,
    openBackX1,
    openBackX2,
    door,
    windows,
    seats,
  }
}
