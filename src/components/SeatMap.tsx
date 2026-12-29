import { useMemo, useRef, type KeyboardEvent } from 'react'
import type {
  Seat,
  SeatResult,
  TripResult,
  Vehicle,
  VehicleId,
} from '@/core/types'
import { vehicleOf } from '@/core/vehicles'
import {
  computeVehicleLayout,
  exposureStep,
  findNextSeat,
  seatShapePath,
  type ArrowDirection,
} from '@/components/seatMapUtils'

export interface SeatMapProps {
  vehicleId: VehicleId
  result: TripResult | null
  goodSeatIds?: string[]
  selectedSeatId: string | null
  onSelectSeat: (seatId: string) => void
}

const EXPOSURE_STEPS = [1, 2, 3, 4, 5] as const

const KEY_TO_DIRECTION: Record<string, ArrowDirection> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

function getSeatAriaLabel(
  seat: Seat,
  seatResult: SeatResult | undefined,
  roadMinutes: number | undefined,
  isGood: boolean,
): string {
  if (seat.isDriver) return `${seat.label}, driver seat, cannot be selected`
  const parts = [seat.label]
  if (seatResult && roadMinutes !== undefined) {
    const mins = Math.round(seatResult.sunMinutes)
    parts.push(
      mins <= 0
        ? 'no sun on this trip'
        : `in the sun for ${mins} of ${Math.round(roadMinutes)} minutes`,
    )
  }
  if (isGood) parts.push('good seat')
  return parts.join(', ')
}

function hullPath(
  x: number,
  y: number,
  w: number,
  h: number,
  hasOpenBack: boolean,
  openX1: number,
  openX2: number,
): string {
  const topR = 20
  const botR = 12
  if (!hasOpenBack) {
    return [
      `M ${x + topR} ${y}`,
      `L ${x + w - topR} ${y}`,
      `Q ${x + w} ${y} ${x + w} ${y + topR}`,
      `L ${x + w} ${y + h - botR}`,
      `Q ${x + w} ${y + h} ${x + w - botR} ${y + h}`,
      `L ${x + botR} ${y + h}`,
      `Q ${x} ${y + h} ${x} ${y + h - botR}`,
      `L ${x} ${y + topR}`,
      `Q ${x} ${y} ${x + topR} ${y}`,
      'Z',
    ].join(' ')
  }

  // Jeepney open back: wall wraps around left, front, right, and stops at the open rear doorway.
  return [
    `M ${openX1} ${y + h}`,
    `L ${x + botR} ${y + h}`,
    `Q ${x} ${y + h} ${x} ${y + h - botR}`,
    `L ${x} ${y + topR}`,
    `Q ${x} ${y} ${x + topR} ${y}`,
    `L ${x + w - topR} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + topR}`,
    `L ${x + w} ${y + h - botR}`,
    `Q ${x + w} ${y + h} ${x + w - botR} ${y + h}`,
    `L ${openX2} ${y + h}`,
  ].join(' ')
}

export function SeatMap({
  vehicleId,
  result,
  goodSeatIds,
  selectedSeatId,
  onSelectSeat,
}: SeatMapProps) {
  const vehicle: Vehicle = vehicleOf(vehicleId)
  const seatRefs = useRef<Map<string, SVGGElement>>(new Map())

  const layout = useMemo(() => computeVehicleLayout(vehicle), [vehicle])

  const backBench = useMemo(() => {
    const boxes = layout.seats.filter((box) => /^back bench/i.test(box.seat.label))
    if (boxes.length < 2) return null
    const left = Math.min(...boxes.map((box) => box.cx - box.width / 2))
    const right = Math.max(...boxes.map((box) => box.cx + box.width / 2))
    const { cy, height } = boxes[0]
    return { x: left - 2, y: cy - height / 2 + 6, width: right - left + 4, height: height + 1 }
  }, [layout])

  const resultBySeatId = useMemo(() => {
    const map = new Map<string, SeatResult>()
    if (!result) return map
    for (const entry of result.seats) {
      map.set(entry.seatId, entry)
    }
    return map
  }, [result])

  const goodSet = useMemo(() => {
    if (goodSeatIds) return new Set(goodSeatIds)
    if (result && result.seatMatters && result.bestSeatId) {
      return new Set([result.bestSeatId])
    }
    return new Set<string>()
  }, [goodSeatIds, result])

  const firstSelectableSeatId = useMemo(
    () => vehicle.seats.find((seat) => !seat.isDriver)?.id ?? null,
    [vehicle],
  )

  const tabStopSeatId =
    selectedSeatId &&
    vehicle.seats.some((s) => s.id === selectedSeatId && !s.isDriver)
      ? selectedSeatId
      : result?.bestSeatId &&
          vehicle.seats.some((s) => s.id === result.bestSeatId && !s.isDriver)
        ? result.bestSeatId
        : firstSelectableSeatId

  function handleSeatKeyDown(
    event: KeyboardEvent<SVGGElement>,
    seatId: string,
  ) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelectSeat(seatId)
      return
    }

    const direction = KEY_TO_DIRECTION[event.key]
    if (!direction) return

    event.preventDefault()
    const nextSeat = findNextSeat(vehicle.seats, seatId, direction)
    if (!nextSeat) return

    onSelectSeat(nextSeat.id)
    seatRefs.current.get(nextSeat.id)?.focus()
  }

  const frontWindow = layout.windows.find((w) => w.face === 'front')
  const sideAndBackWindows = layout.windows.filter(
    (w) =>
      w.face !== 'front' && !(layout.hasOpenBack && w.face === 'back'),
  )

  const cabinFillPath = hullPath(
    layout.cabinX,
    layout.cabinY,
    layout.cabinWidth,
    layout.cabinHeight,
    false,
    layout.openBackX1,
    layout.openBackX2,
  )
  const cabinStrokePath = hullPath(
    layout.cabinX,
    layout.cabinY,
    layout.cabinWidth,
    layout.cabinHeight,
    layout.hasOpenBack,
    layout.openBackX1,
    layout.openBackX2,
  )

  return (
    <section
      aria-label={`${vehicle.label} seat map`}
      className="flex flex-col gap-2.5"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg leading-tight font-bold tracking-tight text-foreground">
          {vehicle.label}
        </h2>
        <span className="sr-only">Click or use arrow keys to choose a seat</span>
        {!selectedSeatId && (
          <span className="text-xs text-muted-foreground">
            Tap a seat to check it
          </span>
        )}
      </div>

      <div className="w-full">
        <svg
          role="radiogroup"
          aria-label={`Choose a seat in the ${vehicle.label}`}
          viewBox={`0 0 ${layout.viewWidth} ${layout.viewHeight}`}
          className="mx-auto block h-auto w-full select-none md:max-w-[266px]"
        >
          {/* Bonnet / front contour line */}
          <path
            d={`M ${layout.cabinX + 26} ${layout.cabinY - 6} Q ${layout.viewWidth / 2} ${layout.cabinY - 15} ${layout.cabinX + layout.cabinWidth - 26} ${layout.cabinY - 6}`}
            fill="none"
            stroke="var(--border)"
            strokeWidth={2}
            strokeLinecap="round"
          />

          {/* Cabin interior fill */}
          <path d={cabinFillPath} fill="var(--card)" stroke="none" />

          {/* Cabin walls (open at rear for jeepney) */}
          <path
            d={cabinStrokePath}
            fill="none"
            stroke="var(--border)"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Jeepney open back threshold */}
          {layout.hasOpenBack && (
            <g aria-hidden="true">
              <line
                x1={layout.openBackX1 + 4}
                y1={layout.cabinY + layout.cabinHeight}
                x2={layout.openBackX2 - 4}
                y2={layout.cabinY + layout.cabinHeight}
                stroke="var(--muted-foreground)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
              <line
                x1={layout.openBackX1 + 10}
                y1={layout.cabinY + layout.cabinHeight + 6}
                x2={layout.openBackX2 - 10}
                y2={layout.cabinY + layout.cabinHeight + 6}
                stroke="var(--border)"
                strokeWidth={2}
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Windscreen at the front */}
          {frontWindow && (
            <path
              d={`M ${frontWindow.x1} ${layout.cabinY + 8} Q ${layout.viewWidth / 2} ${layout.cabinY - 2} ${frontWindow.x2} ${layout.cabinY + 8}`}
              fill="none"
              stroke="var(--foreground)"
              strokeWidth={4.5}
              strokeLinecap="round"
              opacity={0.42}
            />
          )}

          {/* Side and rear windows */}
          {sideAndBackWindows.map((win, index) => (
            <line
              key={`${win.face}-${index}`}
              x1={win.x1}
              y1={win.y1}
              x2={win.x2}
              y2={win.y2}
              stroke="var(--foreground)"
              strokeWidth={4}
              strokeLinecap="round"
              opacity={0.32}
            />
          ))}

          {/* Right-side boarding / sliding door for bus and van */}
          {layout.door && (
            <g aria-hidden="true">
              <line
                x1={layout.door.x}
                y1={layout.door.y1}
                x2={layout.door.x}
                y2={layout.door.y2}
                stroke="var(--card)"
                strokeWidth={5}
              />
              <line
                x1={layout.door.x + 3}
                y1={layout.door.y1 + 2}
                x2={layout.door.x + 3}
                y2={layout.door.y2 - 2}
                stroke="var(--foreground)"
                strokeWidth={2}
                strokeLinecap="round"
                opacity={0.65}
              />
              <path
                d={`M ${layout.door.x + 3} ${layout.door.y1 + 2} L ${layout.door.x - 2} ${layout.door.y1 + 2} M ${layout.door.x + 3} ${layout.door.y2 - 2} L ${layout.door.x - 2} ${layout.door.y2 - 2}`}
                stroke="var(--foreground)"
                strokeWidth={1.5}
                strokeLinecap="round"
                opacity={0.55}
              />
            </g>
          )}

          {/* The bus's back row is one long bench */}
          {backBench && (
            <rect
              x={backBench.x}
              y={backBench.y}
              width={backBench.width}
              height={backBench.height}
              rx={9}
              fill="var(--muted)"
              stroke="var(--seat-outline)"
              strokeWidth={1.25}
            />
          )}

          {/* Seats */}
          {layout.seats.map((box) => {
            const { seat } = box
            const isDriver = Boolean(seat.isDriver)
            const seatResult = resultBySeatId.get(seat.id)
            const isGood = !isDriver && goodSet.has(seat.id)
            const isSelected = !isDriver && selectedSeatId === seat.id
            const isTabStop = !isDriver && tabStopSeatId === seat.id

            const facing = ((seat.facing % 360) + 360) % 360
            const isSideways =
              (facing >= 45 && facing < 135) || (facing >= 225 && facing < 315)
            const pathW = isSideways ? box.height : box.width
            const pathH = isSideways ? box.width : box.height
            const dPath = seatShapePath(pathW, pathH)
            const backrestY = pathH / 2 - 4

            if (isDriver) {
              const wheelR = Math.min(box.width, box.height) * 0.27
              return (
                <g
                  key={seat.id}
                  aria-disabled="true"
                  aria-label={getSeatAriaLabel(seat, undefined, undefined, false)}
                >
                  <title>{`${seat.label} (driver)`}</title>
                  <g transform={`translate(${box.cx}, ${box.cy}) rotate(${facing})`}>
                    <path
                      d={dPath}
                      fill="var(--muted)"
                      stroke="var(--seat-outline)"
                      strokeWidth={1.25}
                      strokeDasharray="3 3"
                    />
                  </g>
                  {/* Steering wheel alone */}
                  <circle
                    cx={box.cx}
                    cy={box.cy}
                    r={wheelR}
                    fill="none"
                    stroke="var(--muted-foreground)"
                    strokeWidth={2}
                  />
                  <circle
                    cx={box.cx}
                    cy={box.cy}
                    r={2.2}
                    fill="var(--muted-foreground)"
                  />
                  <line
                    x1={box.cx - wheelR}
                    y1={box.cy}
                    x2={box.cx + wheelR}
                    y2={box.cy}
                    stroke="var(--muted-foreground)"
                    strokeWidth={1.6}
                  />
                  <line
                    x1={box.cx}
                    y1={box.cy}
                    x2={box.cx}
                    y2={box.cy + wheelR}
                    stroke="var(--muted-foreground)"
                    strokeWidth={1.6}
                  />
                </g>
              )
            }

            const step =
              result && seatResult
                ? exposureStep(seatResult.sunMinutes, result.roadMinutes)
                : null

            const fillColor = step ? `var(--exposure-${step})` : 'var(--muted)'
            const textColor = step
              ? `var(--exposure-${step}-fg)`
              : 'var(--foreground)'

            const labelText =
              result && seatResult
                ? String(Math.round(seatResult.sunMinutes))
                : seat.id

            return (
              <g
                key={seat.id}
                ref={(node) => {
                  if (node) {
                    seatRefs.current.set(seat.id, node)
                  } else {
                    seatRefs.current.delete(seat.id)
                  }
                }}
                role="radio"
                tabIndex={isTabStop ? 0 : -1}
                aria-checked={isSelected}
                aria-label={getSeatAriaLabel(
                  seat,
                  seatResult,
                  result?.roadMinutes,
                  isGood,
                )}
                className="group cursor-pointer outline-none"
                onClick={() => onSelectSeat(seat.id)}
                onKeyDown={(event) => handleSeatKeyDown(event, seat.id)}
              >
                <title>
                  {getSeatAriaLabel(
                    seat,
                    seatResult,
                    result?.roadMinutes,
                    isGood,
                  )}
                </title>

                {/* Expanded transparent hit area so phone targets stay >= 44 px */}
                <rect
                  x={box.cx - box.hitWidth / 2}
                  y={box.cy - box.hitHeight / 2}
                  width={box.hitWidth}
                  height={box.hitHeight}
                  fill="transparent"
                />

                {/* Visible keyboard focus ring */}
                <rect
                  x={box.cx - box.width / 2 - 3.5}
                  y={box.cy - box.height / 2 - 3.5}
                  width={box.width + 7}
                  height={box.height + 7}
                  rx={9}
                  ry={9}
                  fill="none"
                  stroke="var(--ring)"
                  strokeWidth={2.5}
                  className="opacity-0 group-focus-visible:opacity-100"
                />

                {/* Seat silhouette facing the right direction */}
                <g transform={`translate(${box.cx}, ${box.cy}) rotate(${facing})`}>
                  <path
                    d={dPath}
                    fill={fillColor}
                    stroke={
                      isSelected ? 'var(--foreground)' : 'var(--seat-outline)'
                    }
                    strokeWidth={isSelected ? 2.75 : 1.35}
                    className="seat-fill-transition"
                  />
                  {/* Curved backrest contour */}
                  <line
                    x1={-(pathW / 2 - 6)}
                    y1={backrestY}
                    x2={pathW / 2 - 6}
                    y2={backrestY}
                    stroke={textColor}
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    opacity={0.35}
                  />
                </g>

                {/* Upright plain minute number (or seat id before planning) */}
                <text
                  x={box.cx}
                  y={box.cy + 4}
                  textAnchor="middle"
                  fontSize={result ? 12 : 10.5}
                  fontWeight={700}
                  fill={textColor}
                >
                  {labelText}
                </text>

                {/* Good seat badge (every good seat is marked) */}
                {isGood && (
                  <g
                    transform={`translate(${box.cx + box.width / 2 - 4}, ${box.cy - box.height / 2 + 4})`}
                    aria-hidden="true"
                  >
                    <circle
                      cx={0}
                      cy={0}
                      r={6}
                      fill="var(--foreground)"
                      stroke="var(--card)"
                      strokeWidth={1.5}
                    />
                    <path
                      d="M-2.6 0.2 L-0.7 2.1 L2.7 -1.9"
                      fill="none"
                      stroke="var(--card)"
                      strokeWidth={1.7}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )}
              </g>
            )
          })}
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-col gap-2 text-xs text-muted-foreground">
        <div className="flex items-center justify-between">
          <span className="font-medium text-foreground">Minutes in the sun</span>
          <span>Shade to sun</span>
        </div>
        <div
          className="grid grid-cols-5 gap-1"
          role="img"
          aria-label="5-step scale from shade (teal) through pale yellow to sun (amber)"
        >
          {EXPOSURE_STEPS.map((step) => (
            <span
              key={step}
              className="h-3 rounded-xs border border-[var(--seat-outline)]"
              style={{ backgroundColor: `var(--exposure-${step})` }}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <svg
              width={13}
              height={13}
              viewBox="-7 -7 14 14"
              aria-hidden="true"
              className="shrink-0"
            >
              <circle cx={0} cy={0} r={6} fill="var(--foreground)" />
              <path
                d="M-2.6 0.2 L-0.7 2.1 L2.7 -1.9"
                fill="none"
                stroke="var(--card)"
                strokeWidth={1.7}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Good seat</span>
          </span>

          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block size-3.5 rounded-xs border border-dashed border-[var(--seat-outline)] bg-muted"
              aria-hidden="true"
            />
            <span>Driver</span>
          </span>

          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-1 w-4 rounded-full bg-foreground/40"
              aria-hidden="true"
            />
            <span>Window</span>
          </span>
        </div>
      </div>
    </section>
  )
}
