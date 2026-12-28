import { useMemo, useRef, type KeyboardEvent } from 'react'
import type {
  Seat,
  SeatResult,
  TripResult,
  Vehicle,
  VehicleId,
} from '@/core/types'
import { VEHICLES } from '@/core/vehicles'
import {
  computeVehicleLayout,
  exposureStep,
  findNextSeat,
  type ArrowDirection,
  type SeatBox,
} from '@/components/seatMapUtils'

export interface SeatMapProps {
  vehicleId: VehicleId
  result: TripResult | null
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

function renderBackrest(box: SeatBox, strokeColor: string) {
  const { seat, x, y, width, height } = box
  const inset = 5
  const facing = ((seat.facing % 360) + 360) % 360

  // Draw a subtle bar on the back edge opposite the passenger's facing direction.
  if (facing >= 45 && facing < 135) {
    // Facing right (+x) -> backrest on left edge
    return (
      <line
        x1={x + 3.5}
        y1={y + inset}
        x2={x + 3.5}
        y2={y + height - inset}
        stroke={strokeColor}
        strokeWidth={2.5}
        strokeLinecap="round"
        opacity={0.55}
      />
    )
  }
  if (facing >= 225 && facing < 315) {
    // Facing left (-x) -> backrest on right edge
    return (
      <line
        x1={x + width - 3.5}
        y1={y + inset}
        x2={x + width - 3.5}
        y2={y + height - inset}
        stroke={strokeColor}
        strokeWidth={2.5}
        strokeLinecap="round"
        opacity={0.55}
      />
    )
  }
  if (facing >= 135 && facing < 225) {
    // Facing backward (-y) -> backrest on top edge
    return (
      <line
        x1={x + inset}
        y1={y + 3.5}
        x2={x + width - inset}
        y2={y + 3.5}
        stroke={strokeColor}
        strokeWidth={2.5}
        strokeLinecap="round"
        opacity={0.55}
      />
    )
  }
  // Facing forward (+y, top of SVG) -> backrest on bottom edge
  return (
    <line
      x1={x + inset}
      y1={y + height - 3.5}
      x2={x + width - inset}
      y2={y + height - 3.5}
      stroke={strokeColor}
      strokeWidth={2.5}
      strokeLinecap="round"
      opacity={0.55}
    />
  )
}

function getSeatAriaLabel(
  seat: Seat,
  seatResult: SeatResult | undefined,
  roadMinutes: number | undefined,
  isBest: boolean,
): string {
  if (seat.isDriver) return `${seat.label}, driver seat, cannot be selected`
  const parts = [seat.label]
  if (seatResult && roadMinutes !== undefined) {
    parts.push(
      `in the sun for ${Math.round(seatResult.sunMinutes)} of ${Math.round(roadMinutes)} minutes`,
    )
  }
  if (isBest) parts.push('best seat')
  return parts.join(', ')
}

export function SeatMap({
  vehicleId,
  result,
  selectedSeatId,
  onSelectSeat,
}: SeatMapProps) {
  const vehicle: Vehicle = VEHICLES[vehicleId]
  const seatRefs = useRef<Map<string, SVGGElement>>(new Map())

  const layout = useMemo(() => computeVehicleLayout(vehicle), [vehicle])

  const resultBySeatId = useMemo(() => {
    const map = new Map<string, SeatResult>()
    if (!result) return map
    for (const entry of result.seats) {
      map.set(entry.seatId, entry)
    }
    return map
  }, [result])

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

  return (
    <section aria-label={`${vehicle.label} seat map`} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">
          Seat map ({vehicle.label})
        </h2>
        <span className="text-xs text-muted-foreground">
          Click or use arrow keys
        </span>
      </div>

      <div className="w-full py-1">
        <svg
          role="radiogroup"
          aria-label={`Choose a seat in the ${vehicle.label}`}
          viewBox={`0 0 ${layout.viewWidth} ${layout.viewHeight}`}
          className="mx-auto block h-auto w-full max-w-[336px] select-none"
        >
          {/* Front direction indicator */}
          <text
            x={layout.viewWidth / 2}
            y={18}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            letterSpacing="0.08em"
            fill="var(--muted-foreground)"
          >
            FRONT
          </text>

          {/* Cabin hull */}
          <rect
            x={layout.cabinX}
            y={layout.cabinY}
            width={layout.cabinWidth}
            height={layout.cabinHeight}
            rx={14}
            ry={14}
            fill="var(--card)"
            stroke="var(--border)"
            strokeWidth={3}
          />

          {/* Windows / openings along cabin faces */}
          {layout.windows.map((win, index) => (
            <line
              key={`${win.face}-${index}`}
              x1={win.x1}
              y1={win.y1}
              x2={win.x2}
              y2={win.y2}
              stroke="var(--foreground)"
              strokeWidth={5}
              strokeLinecap="round"
              opacity={0.35}
            />
          ))}

          {/* Seats */}
          {layout.seats.map((box) => {
            const { seat } = box
            const isDriver = Boolean(seat.isDriver)
            const seatResult = resultBySeatId.get(seat.id)
            const isBest = Boolean(
              !isDriver &&
                result &&
                result.seatMatters &&
                result.bestSeatId === seat.id,
            )
            const isSelected = !isDriver && selectedSeatId === seat.id
            const isTabStop = !isDriver && tabStopSeatId === seat.id

            if (isDriver) {
              const wheelR = Math.min(box.width, box.height) * 0.22
              return (
                <g
                  key={seat.id}
                  aria-disabled="true"
                  aria-label={getSeatAriaLabel(seat, undefined, undefined, false)}
                >
                  <title>{`${seat.label} (driver)`}</title>
                  <rect
                    x={box.x}
                    y={box.y}
                    width={box.width}
                    height={box.height}
                    rx={7}
                    ry={7}
                    fill="var(--muted)"
                    stroke="var(--border)"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                  />
                  {/* Steering wheel icon */}
                  <circle
                    cx={box.cx}
                    cy={box.cy - 2}
                    r={wheelR}
                    fill="none"
                    stroke="var(--muted-foreground)"
                    strokeWidth={1.75}
                  />
                  <line
                    x1={box.cx - wheelR}
                    y1={box.cy - 2}
                    x2={box.cx + wheelR}
                    y2={box.cy - 2}
                    stroke="var(--muted-foreground)"
                    strokeWidth={1.5}
                  />
                  <line
                    x1={box.cx}
                    y1={box.cy - 2}
                    x2={box.cx}
                    y2={box.cy - 2 + wheelR}
                    stroke="var(--muted-foreground)"
                    strokeWidth={1.5}
                  />
                  <text
                    x={box.cx}
                    y={box.y + box.height - 5}
                    textAnchor="middle"
                    fontSize={8.5}
                    fontWeight={600}
                    fill="var(--muted-foreground)"
                  >
                    DRV
                  </text>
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

            const sunMinutesLabel =
              result && seatResult
                ? `${Math.round(seatResult.sunMinutes)}m`
                : null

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
                  isBest,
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
                    isBest,
                  )}
                </title>

                {/* Visible focus ring */}
                <rect
                  x={box.x - 4}
                  y={box.y - 4}
                  width={box.width + 8}
                  height={box.height + 8}
                  rx={10}
                  ry={10}
                  fill="none"
                  stroke="var(--ring)"
                  strokeWidth={2.5}
                  className="opacity-0 group-focus-visible:opacity-100"
                />

                {/* Seat shape */}
                <rect
                  x={box.x}
                  y={box.y}
                  width={box.width}
                  height={box.height}
                  rx={7}
                  ry={7}
                  fill={fillColor}
                  stroke={isSelected ? 'var(--foreground)' : 'var(--border)'}
                  strokeWidth={isSelected ? 3 : 1.25}
                />

                {renderBackrest(box, textColor)}

                {/* Seat ID and sun minutes */}
                <text
                  x={box.cx}
                  y={sunMinutesLabel ? box.cy - 2 : box.cy + 4}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={700}
                  fill={textColor}
                >
                  {seat.id}
                </text>

                {sunMinutesLabel && (
                  <text
                    x={box.cx}
                    y={box.cy + 10}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={600}
                    fill={textColor}
                  >
                    {sunMinutesLabel}
                  </text>
                )}

                {/* Best seat icon badge (checkmark inside solid circle) */}
                {isBest && (
                  <g
                    transform={`translate(${box.x + box.width - 7}, ${box.y + 7})`}
                    aria-hidden="true"
                  >
                    <circle
                      cx={0}
                      cy={0}
                      r={7}
                      fill="var(--foreground)"
                      stroke="var(--background)"
                      strokeWidth={1.5}
                    />
                    <path
                      d="M-3 0.2 L-0.8 2.4 L3.2 -2.2"
                      fill="none"
                      stroke="var(--background)"
                      strokeWidth={1.8}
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
        <div className="flex items-center gap-2">
          <span className="shrink-0 font-medium text-foreground">Shade</span>
          <div
            className="grid flex-1 grid-cols-5 gap-1"
            role="img"
            aria-label="5-step scale from shade (blue-teal) to sun (amber)"
          >
            {EXPOSURE_STEPS.map((step) => (
              <span
                key={step}
                className="h-3 rounded-xs border border-border"
                style={{ backgroundColor: `var(--exposure-${step})` }}
              />
            ))}
          </div>
          <span className="shrink-0 font-medium text-foreground">Sun</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <svg
              width={14}
              height={14}
              viewBox="-8 -8 16 16"
              aria-hidden="true"
              className="shrink-0"
            >
              <circle cx={0} cy={0} r={7} fill="var(--foreground)" />
              <path
                d="M-3 0.2 L-0.8 2.4 L3.2 -2.2"
                fill="none"
                stroke="var(--background)"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Best seat</span>
          </span>

          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block size-3.5 rounded-xs border border-dashed border-border bg-muted"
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
