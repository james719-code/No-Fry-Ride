import { sunPosition } from '@/core/sun'
import { NAGA_LAT, NAGA_LNG } from '../sunModel'

interface SkyPoint {
  minutes: number
  azimuth: number
  elevation: number
  x: number
  y: number
}

// Chart coordinate system: azimuth (68 deg E -> 292 deg W) vs elevation (0 deg -> 88 deg)
const VIEW_W = 680
const VIEW_H = 420
const PAD_LEFT = 48
const PAD_RIGHT = 24
const PAD_TOP = 34
const PAD_BOTTOM = 52

const PLOT_W = VIEW_W - PAD_LEFT - PAD_RIGHT
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM

const AZ_MIN = 68
const AZ_MAX = 292
const EL_MIN = 0
const EL_MAX = 88

function projectX(azimuth: number): number {
  return PAD_LEFT + ((azimuth - AZ_MIN) / (AZ_MAX - AZ_MIN)) * PLOT_W
}

function projectY(elevation: number): number {
  return PAD_TOP + (1 - (elevation - EL_MIN) / (EL_MAX - EL_MIN)) * PLOT_H
}

function phtTimestamp(dateIso: string, minutes: number): number {
  const hh = Math.floor(minutes / 60)
  const mm = minutes % 60
  return Date.parse(`${dateIso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+08:00`)
}

function sampleDayCurve(dateIso: string): SkyPoint[] {
  const raw: SkyPoint[] = []
  for (let m = 5 * 60 + 40; m <= 18 * 60 + 20; m += 5) {
    const pos = sunPosition(phtTimestamp(dateIso, m), NAGA_LNG, NAGA_LAT)
    raw.push({
      minutes: m,
      azimuth: pos.azimuth,
      elevation: pos.elevation,
      x: projectX(pos.azimuth),
      y: projectY(pos.elevation),
    })
  }

  // Clip to elevation >= 0, interpolating exact sunrise and sunset crossings.
  const clipped: SkyPoint[] = []
  for (let i = 0; i < raw.length; i++) {
    const curr = raw[i]
    const prev = i > 0 ? raw[i - 1] : null

    if (prev && prev.elevation < 0 && curr.elevation >= 0) {
      const t = (0 - prev.elevation) / (curr.elevation - prev.elevation)
      const az = prev.azimuth + t * (curr.azimuth - prev.azimuth)
      const mins = prev.minutes + t * (curr.minutes - prev.minutes)
      clipped.push({ minutes: mins, azimuth: az, elevation: 0, x: projectX(az), y: projectY(0) })
    }

    if (curr.elevation >= 0) {
      clipped.push(curr)
    }

    if (prev && prev.elevation >= 0 && curr.elevation < 0) {
      const t = (0 - prev.elevation) / (curr.elevation - prev.elevation)
      const az = prev.azimuth + t * (curr.azimuth - prev.azimuth)
      const mins = prev.minutes + t * (curr.minutes - prev.minutes)
      clipped.push({ minutes: mins, azimuth: az, elevation: 0, x: projectX(az), y: projectY(0) })
    }
  }
  return clipped
}

/** Converts sampled sky coordinates into a smooth Catmull-Rom SVG cubic path. */
function buildSmoothPath(points: SkyPoint[]): string {
  if (points.length < 2) return ''
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

function sampleHourMarkers(dateIso: string): SkyPoint[] {
  const markers: SkyPoint[] = []
  for (let hour = 6; hour <= 18; hour++) {
    const pos = sunPosition(phtTimestamp(dateIso, hour * 60), NAGA_LNG, NAGA_LAT)
    if (pos.elevation > 2) {
      markers.push({
        minutes: hour * 60,
        azimuth: pos.azimuth,
        elevation: pos.elevation,
        x: projectX(pos.azimuth),
        y: projectY(pos.elevation),
      })
    }
  }
  return markers
}

function formatHour(minutes: number): string {
  const hour24 = Math.round(minutes / 60)
  const suffix = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  return `${hour12} ${suffix}`
}

const MARCH_CURVE = sampleDayCurve('2026-03-21')
const DEC_CURVE = sampleDayCurve('2026-12-21')
const MARCH_PATH = buildSmoothPath(MARCH_CURVE)
const DEC_PATH = buildSmoothPath(DEC_CURVE)

const MARCH_HOURS = sampleHourMarkers('2026-03-21')
const DEC_HOURS = sampleHourMarkers('2026-12-21')

const MARCH_LABELED = new Set([7 * 60, 9 * 60, 12 * 60, 15 * 60, 17 * 60])
const DEC_LABELED = new Set([8 * 60, 12 * 60, 16 * 60])

const COMPASS_TICKS = [
  { azimuth: 90, label: 'East' },
  { azimuth: 135, label: 'SE' },
  { azimuth: 180, label: 'South' },
  { azimuth: 225, label: 'SW' },
  { azimuth: 270, label: 'West' },
] as const

const ELEVATION_TICKS = [
  { elevation: 30, label: '30°' },
  { elevation: 60, label: '60°' },
] as const

const MARCH_PEAK = MARCH_HOURS.find((p) => p.minutes === 12 * 60)!
const DEC_PEAK = DEC_HOURS.find((p) => p.minutes === 12 * 60)!

export function SunPathChart() {
  const horizonY = projectY(0)

  return (
    <figure className="landing-media-frame overflow-hidden rounded-3xl bg-white p-4 sm:p-7">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="landing-display text-lg font-bold tracking-tight text-[var(--landing-ink)] sm:text-xl">
          Sun path over Naga City
        </p>
        <p className="text-sm font-medium text-[var(--landing-ink-muted)]">
          How high the sun stands, by direction
        </p>
      </div>

      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="block h-auto w-full"
        role="img"
        aria-label="Sun path chart for Naga City comparing 21 March and 21 December. On 21 March the sun rises near East, peaks near 77 degrees around 12 PM, and sets near West. On 21 December it stays lower across the southern sky, peaking near 53 degrees around 12 PM."
      >
        {/* Clean daylight sky canvas */}
        <rect
          x={PAD_LEFT}
          y={PAD_TOP}
          width={PLOT_W}
          height={PLOT_H}
          rx="14"
          fill="#F4F9FC"
        />

        {/* Soft lower-sky warmth where angled sun enters side windows more deeply */}
        <rect
          x={PAD_LEFT}
          y={projectY(45)}
          width={PLOT_W}
          height={horizonY - projectY(45)}
          fill="#FEF5E1"
          opacity="0.72"
        />

        {/* Vertical compass guide lines */}
        {COMPASS_TICKS.map((tick) => {
          const x = projectX(tick.azimuth)
          const isCardinal = tick.azimuth === 90 || tick.azimuth === 180 || tick.azimuth === 270
          return (
            <g key={tick.azimuth}>
              <line
                x1={x}
                y1={PAD_TOP}
                x2={x}
                y2={horizonY}
                stroke={isCardinal ? '#C7DBE7' : '#DBE8F0'}
                strokeWidth={isCardinal ? '1.25' : '1'}
                strokeDasharray={isCardinal ? undefined : '4 5'}
              />
              <text
                x={x}
                y={horizonY + 28}
                textAnchor="middle"
                fontSize={isCardinal ? '15' : '13'}
                fontWeight={isCardinal ? '700' : '500'}
                fill={isCardinal ? '#0F1A38' : '#344768'}
              >
                {tick.label}
              </text>
            </g>
          )
        })}

        {/* Horizontal elevation reference lines */}
        {ELEVATION_TICKS.map((tick) => {
          const y = projectY(tick.elevation)
          return (
            <g key={tick.elevation}>
              <line
                x1={PAD_LEFT}
                y1={y}
                x2={VIEW_W - PAD_RIGHT}
                y2={y}
                stroke="#D1E1EB"
                strokeWidth="1"
              />
              <text
                x={PAD_LEFT - 12}
                y={y + 5}
                textAnchor="end"
                fontSize="14"
                fontWeight="600"
                fill="#344768"
              >
                {tick.label}
              </text>
            </g>
          )
        })}

        {/* Horizon baseline */}
        <line
          x1={PAD_LEFT}
          y1={horizonY}
          x2={VIEW_W - PAD_RIGHT}
          y2={horizonY}
          stroke="#0F1A38"
          strokeWidth="1.75"
          opacity="0.35"
        />
        <text
          x={PAD_LEFT - 12}
          y={horizonY + 5}
          textAnchor="end"
          fontSize="14"
          fontWeight="600"
          fill="#344768"
        >
          0°
        </text>

        {/* 21 March curve (higher equinox arc, sea teal) */}
        <path
          d={MARCH_PATH}
          fill="none"
          stroke="#125D6B"
          strokeWidth="4"
          strokeLinecap="round"
        />

        {/* 21 December curve (lower southern solstice arc, warm sun amber) */}
        <path
          d={DEC_PATH}
          fill="none"
          stroke="#C96C0A"
          strokeWidth="4"
          strokeLinecap="round"
        />

        {/* Hour dots and in-place time labels for 21 March */}
        {MARCH_HOURS.map((pt) => {
          const isLabeled = MARCH_LABELED.has(pt.minutes)
          const hour = pt.minutes / 60
          let dx = 0
          let dy = -14
          let anchor: 'start' | 'middle' | 'end' = 'middle'

          if (hour === 7) {
            dx = -11
            dy = 5
            anchor = 'end'
          } else if (hour === 9) {
            dx = -12
            dy = 4
            anchor = 'end'
          } else if (hour === 12) {
            dx = 0
            dy = -14
            anchor = 'middle'
          } else if (hour === 15) {
            dx = 12
            dy = 4
            anchor = 'start'
          } else if (hour === 17) {
            dx = 11
            dy = 5
            anchor = 'start'
          }

          return (
            <g key={`mar-${pt.minutes}`}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isLabeled ? 5.5 : 3.4}
                fill={isLabeled ? '#125D6B' : '#FFFFFF'}
                stroke="#125D6B"
                strokeWidth="2.4"
              />
              {isLabeled && (
                <text
                  x={pt.x + dx}
                  y={pt.y + dy}
                  textAnchor={anchor}
                  fontSize="14.5"
                  fontWeight="700"
                  fill="#0F1A38"
                >
                  {formatHour(pt.minutes)}
                </text>
              )}
            </g>
          )
        })}

        {/* Hour dots and in-place time labels for 21 December */}
        {DEC_HOURS.map((pt) => {
          const isLabeled = DEC_LABELED.has(pt.minutes)
          const hour = pt.minutes / 60
          let dx = 0
          let dy = 22
          let anchor: 'start' | 'middle' | 'end' = 'middle'

          if (hour === 8) {
            dx = 11
            dy = 12
            anchor = 'start'
          } else if (hour === 12) {
            dx = 0
            dy = 23
            anchor = 'middle'
          } else if (hour === 16) {
            dx = -11
            dy = 12
            anchor = 'end'
          }

          return (
            <g key={`dec-${pt.minutes}`}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isLabeled ? 5.5 : 3.4}
                fill={isLabeled ? '#C96C0A' : '#FFFFFF'}
                stroke="#C96C0A"
                strokeWidth="2.4"
              />
              {isLabeled && (
                <text
                  x={pt.x + dx}
                  y={pt.y + dy}
                  textAnchor={anchor}
                  fontSize="14.5"
                  fontWeight="700"
                  fill="#7A3E04"
                >
                  {formatHour(pt.minutes)}
                </text>
              )}
            </g>
          )
        })}

        {/* Direct in-place curve labels positioned in open sky space with zero overlaps */}
        <g>
          <text
            x={projectX(180)}
            y={MARCH_PEAK.y + 34}
            textAnchor="middle"
            fontSize="17"
            fontWeight="800"
            fill="#125D6B"
          >
            21 March
          </text>
          <text
            x={projectX(180)}
            y={MARCH_PEAK.y + 53}
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="600"
            fill="#125D6B"
          >
            high arc, up to {Math.round(MARCH_PEAK.elevation)}°
          </text>
        </g>

        <g>
          <text
            x={projectX(180)}
            y={DEC_PEAK.y + 66}
            textAnchor="middle"
            fontSize="17"
            fontWeight="800"
            fill="#8F4804"
          >
            21 December
          </text>
          <text
            x={projectX(180)}
            y={DEC_PEAK.y + 85}
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="600"
            fill="#8F4804"
          >
            lower southern arc, up to {Math.round(DEC_PEAK.elevation)}°
          </text>
        </g>
      </svg>

      <figcaption className="mt-3 text-sm leading-relaxed text-[var(--landing-ink-muted)] sm:text-[0.9375rem]">
        Computed for Naga City (13.6° N, 123.2° E). In December the sun tracks lower across the southern sky, sending angled light farther across cabin seats than it does in March.
      </figcaption>
    </figure>
  )
}
