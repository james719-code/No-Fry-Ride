import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_MINUTES,
  MAX_MINUTES,
  MIN_MINUTES,
  type DriveDirection,
  evaluateJeepneyDemo,
  exposureSeatColor,
} from './sunModel'

const SVG_WIDTH = 920
const SVG_HEIGHT = 440

// Semicircular sun arc across the sky
const ARC_CX = 460
const ARC_CY = 210
const ARC_RX = 350
const ARC_RY = 156

const DRIFT_MINUTES_PER_SEC = 20

function sunPointForMinutes(minutes: number): { x: number; y: number; progress: number } {
  const progress = (minutes - MIN_MINUTES) / (MAX_MINUTES - MIN_MINUTES)
  // Map [0, 1] onto [0.94*PI, 0.06*PI] so the sun stays clear of the edges at 6 AM / 6 PM.
  const angle = Math.PI * (0.94 - progress * 0.88)
  return {
    x: ARC_CX + ARC_RX * Math.cos(angle),
    y: ARC_CY - ARC_RY * Math.sin(angle),
    progress,
  }
}

function minutesFromSvgX(svgX: number): number {
  const minX = ARC_CX - ARC_RX * Math.cos(0.06 * Math.PI)
  const maxX = ARC_CX + ARC_RX * Math.cos(0.06 * Math.PI)
  const clampedX = Math.min(maxX, Math.max(minX, svgX))
  const cosVal = (clampedX - ARC_CX) / ARC_RX
  const angle = Math.acos(Math.min(1, Math.max(-1, cosVal)))
  const progress = (0.94 * Math.PI - angle) / (0.88 * Math.PI)
  const rawMinutes = MIN_MINUTES + progress * (MAX_MINUTES - MIN_MINUTES)
  // Snap to 5-minute steps when dragging for clean clock readouts
  return Math.round(rawMinutes / 5) * 5
}

const SUN_ARC_PATH = (() => {
  const start = sunPointForMinutes(MIN_MINUTES)
  const end = sunPointForMinutes(MAX_MINUTES)
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${ARC_RX} ${ARC_RY} 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`
})()

const SUN_RAY_ANGLES = Array.from({ length: 12 }, (_, i) => i * 30)

interface PassengerRowProps {
  seats: ReturnType<typeof evaluateJeepneyDemo>['leftSeats']
  yTop: number
  isShadySide: boolean
  benchTag: string
  tagY: number
}

function JeepneyBenchRow({ seats, yTop, isShadySide, benchTag, tagY }: PassengerRowProps) {
  // 8 seats spaced evenly across x = 236..556 (front seat 1 near cab on right, seat 8 near rear on left)
  const startX = 548
  const stepX = 43

  return (
    <g>
      {/* Bench cushion bar */}
      <rect
        x="228"
        y={yTop + 26}
        width="342"
        height="10"
        rx="3"
        fill="#0F1A38"
      />

      {/* Bench label pill on the left side of the cabin window */}
      <g>
        <rect
          x="184"
          y={tagY}
          width="40"
          height="20"
          rx="4"
          fill={isShadySide ? '#F5B818' : '#0F1A38'}
          stroke="#0F1A38"
          strokeWidth="2"
        />
        <text
          x="204"
          y={tagY + 13.5}
          textAnchor="middle"
          fontSize="10"
          fontWeight="800"
          letterSpacing="0.06em"
          fill={isShadySide ? '#0F1A38' : '#FBF4E4'}
        >
          {benchTag}
        </text>
      </g>

      {/* 8 passengers coloured from real seatExposure() */}
      {seats.map((entry, idx) => {
        const cx = startX - idx * stepX
        const fill = exposureSeatColor(entry.exposure)
        const isHot = entry.exposure > 0.7

        return (
          <g key={entry.seat.id}>
            {/* Hot sun halo notch behind fully lit seats */}
            {isHot && (
              <circle
                cx={cx}
                cy={yTop + 9}
                r="11.5"
                fill="#F5B818"
                stroke="#0F1A38"
                strokeWidth="1.5"
              />
            )}
            {/* Shoulders / torso */}
            <path
              d={`M ${cx - 13} ${yTop + 30} C ${cx - 13} ${yTop + 18}, ${cx + 13} ${yTop + 18}, ${cx + 13} ${yTop + 30} Z`}
              className="landing-seat-fill"
              fill={fill}
              stroke="#0F1A38"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* Head */}
            <circle
              cx={cx}
              cy={yTop + 9}
              r="7.5"
              className="landing-seat-fill"
              fill={fill}
              stroke="#0F1A38"
              strokeWidth="2.2"
            />
          </g>
        )
      })}
    </g>
  )
}

export function HeroScene() {
  const [minutes, setMinutes] = useState<number>(DEFAULT_MINUTES)
  const [direction, setDirection] = useState<DriveDirection>('north')
  const [hasInteracted, setHasInteracted] = useState<boolean>(false)
  const [isDragging, setIsDragging] = useState<boolean>(false)

  const svgRef = useRef<SVGSVGElement | null>(null)
  const sliderId = useId()
  const driftDirRef = useRef<1 | -1>(1)
  const minutesFloatRef = useRef<number>(DEFAULT_MINUTES)

  const takeOver = useCallback(() => {
    setHasInteracted(true)
  }, [])

  // Gentle auto-drift until the visitor takes over; never moves if reduced motion is set.
  useEffect(() => {
    if (hasInteracted) return
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return

    const mql = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (mql.matches) return

    let rafId = 0
    let lastTime = performance.now()
    let stopped = false

    const onMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        stopped = true
        cancelAnimationFrame(rafId)
      }
    }
    mql.addEventListener('change', onMotionChange)

    const tick = (now: number) => {
      if (stopped) return
      const dt = Math.min(0.1, (now - lastTime) / 1000)
      lastTime = now

      let next = minutesFloatRef.current + driftDirRef.current * DRIFT_MINUTES_PER_SEC * dt
      if (next >= MAX_MINUTES - 15) {
        next = MAX_MINUTES - 15
        driftDirRef.current = -1
      } else if (next <= MIN_MINUTES + 15) {
        next = MIN_MINUTES + 15
        driftDirRef.current = 1
      }
      minutesFloatRef.current = next
      const rounded = Math.round(next)
      setMinutes((prev) => (prev === rounded ? prev : rounded))

      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)

    return () => {
      stopped = true
      cancelAnimationFrame(rafId)
      mql.removeEventListener('change', onMotionChange)
    }
  }, [hasInteracted])

  const updateFromClientPoint = useCallback((clientX: number) => {
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    if (rect.width <= 0) return
    const svgX = ((clientX - rect.left) / rect.width) * SVG_WIDTH
    const next = minutesFromSvgX(svgX)
    minutesFloatRef.current = next
    setMinutes(next)
  }, [])

  const handleSkyPointerDown = useCallback(
    (event: React.PointerEvent<SVGElement>) => {
      event.preventDefault()
      takeOver()
      setIsDragging(true)
      event.currentTarget.setPointerCapture(event.pointerId)
      updateFromClientPoint(event.clientX)
    },
    [takeOver, updateFromClientPoint],
  )

  const handleSkyPointerMove = useCallback(
    (event: React.PointerEvent<SVGElement>) => {
      if (!isDragging) return
      updateFromClientPoint(event.clientX)
    },
    [isDragging, updateFromClientPoint],
  )

  const handleSkyPointerUp = useCallback((event: React.PointerEvent<SVGElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setIsDragging(false)
  }, [])

  const demo = useMemo(() => evaluateJeepneyDemo(minutes, direction), [minutes, direction])
  const sunPt = useMemo(() => sunPointForMinutes(demo.minutes), [demo.minutes])

  // Shadows swing smoothly opposite the sun across the road and rice berm
  const shadowShift = (0.5 - sunPt.progress) * 116
  const shadowStretch = 1 + Math.abs(0.5 - sunPt.progress) * 0.42
  const sunRotation = sunPt.progress * 110

  // Mayon sunlit slope switches cleanly from east (left) to summit (noon) to west (right)
  const mayonLitPath =
    sunPt.progress < 0.44
      ? 'M 578 102 L 590 102 L 542 256 L 348 256 C 454 224 532 166 578 102 Z'
      : sunPt.progress > 0.56
        ? 'M 590 102 L 602 102 C 648 166 726 224 832 256 L 636 256 L 590 102 Z'
        : 'M 578 102 L 602 102 C 624 134 652 162 686 184 L 494 184 C 528 162 556 134 578 102 Z'

  const driverColor = exposureSeatColor(demo.frontSeats[0]?.exposure ?? 0)
  const frontPassColor = exposureSeatColor(demo.frontSeats[2]?.exposure ?? 0)

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative flex flex-col sm:min-h-[min(100svh,840px)] justify-between border-b-4 border-[var(--landing-night)]"
      style={{ backgroundColor: demo.sky.bands[0] }}
    >
      {/* Top poster masthead on the highest sky band (always >= 8.1:1 contrast with cream) */}
      <header className="mx-auto w-full max-w-6xl px-4 pt-3 pb-2 sm:px-6 sm:pt-5 lg:px-8 lg:pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 sm:pb-3">
          <div className="flex items-center gap-2.5">
            <span
              className="landing-display inline-flex items-center rounded-sm border-2 border-[var(--landing-night)] bg-[var(--landing-mango)] px-2.5 py-0.5 text-xs font-extrabold tracking-[0.14em] text-[var(--landing-night)] uppercase sm:text-sm"
            >
              No-Fry Ride
            </span>
            <span className="text-xs font-semibold tracking-[0.12em] text-[var(--landing-cream)] uppercase sm:text-sm">
              Bicol Sun &amp; Seat Finder
            </span>
          </div>
          <nav aria-label="Site" className="-ml-2 flex items-center gap-2 sm:ml-0 sm:gap-4">
            <a href="#popular-trips" className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-[var(--landing-cream)] underline decoration-[var(--landing-mango)] decoration-2 underline-offset-4 hover:text-[var(--landing-mango)]">
              Popular trips
            </a>
            <a href="#how-it-works" className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-[var(--landing-cream)] underline decoration-[var(--landing-mango)] decoration-2 underline-offset-4 hover:text-[var(--landing-mango)]">
              How it works
            </a>
            <a href="/plan/" className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-[var(--landing-cream)] underline decoration-[var(--landing-mango)] decoration-2 underline-offset-4 hover:text-[var(--landing-mango)]">
              Plan a trip
            </a>
          </nav>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
          <div className="max-w-2xl">
            <h1
              id="hero-heading"
              className="landing-display text-[2.1rem] leading-[0.98] font-extrabold tracking-tight text-[var(--landing-cream)] sm:text-5xl lg:text-[4.15rem]"
            >
              Sit on the shady side.
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-snug font-medium text-[var(--landing-cream)] sm:mt-2.5 sm:text-lg">
              Pick your trip in Bicol and see which seat stays out of the sun.
            </p>
          </div>

          <div className="shrink-0 pt-0.5 sm:pb-1">
            <a
              href="/plan/"
              className="landing-cta landing-display inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-base font-extrabold tracking-tight sm:min-h-[52px] sm:px-7 sm:py-3 sm:text-lg"
            >
              <span>Find my seat</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className="size-5"
                fill="none"
              >
                <path
                  d="M4 10h12m0 0-4.5-4.5M16 10l-4.5 4.5"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
          </div>
        </div>
      </header>

      {/* Interactive screen-printed SVG poster scene */}
      <div className="relative w-full flex-1 flex flex-col justify-end">
        <div className="mx-auto w-full max-w-6xl px-0 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden border-y-3 border-[var(--landing-night)] sm:rounded-t-xl sm:border-x-3 sm:border-b-0">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              className="block h-[225px] w-full select-none sm:h-auto"
              preserveAspectRatio="xMidYMax slice"
              role="img"
              aria-label={`Interactive Bicol poster showing Mount Mayon, coconut palms, rice fields, and a painted jeepney at ${demo.timeLabel} driving ${demo.direction}. ${demo.adviceLine}`}
            >
              {/* 1. Flat sky bands (zero gradients!) */}
              <rect
                x="0"
                y="0"
                width={SVG_WIDTH}
                height="72"
                className="landing-sky-band"
                fill={demo.sky.bands[0]}
              />
              <rect
                x="0"
                y="72"
                width={SVG_WIDTH}
                height="64"
                className="landing-sky-band"
                fill={demo.sky.bands[1]}
              />
              <rect
                x="0"
                y="136"
                width={SVG_WIDTH}
                height="60"
                className="landing-sky-band"
                fill={demo.sky.bands[2]}
              />
              <rect
                x="0"
                y="196"
                width={SVG_WIDTH}
                height="64"
                className="landing-sky-band"
                fill={demo.sky.bands[3]}
              />

              {/* Dashed sun path arc */}
              <path
                d={SUN_ARC_PATH}
                fill="none"
                stroke="#FBF4E4"
                strokeWidth="2.5"
                strokeDasharray="8 10"
                opacity="0.7"
              />

              {/* Flat horizon time markers on solid dark ink pills (>= 15:1 contrast) */}
              <g>
                <rect x="436" y="14" width="48" height="19" rx="4" fill="#0F1A38" />
                <text
                  x="460"
                  y="27"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="800"
                  fill="#FBF4E4"
                >
                  12 PM
                </text>
              </g>

              {/* 2. Distant Bicol hills */}
              <path
                d="M 0 260 L 0 226 Q 92 198 188 224 Q 278 242 380 260 Z"
                className="landing-sky-band"
                fill={demo.sky.mayonShade}
                opacity="0.85"
              />

              {/* 3. Mount Mayon's iconic symmetrical cone */}
              <g>
                <path
                  d="M 348 256 C 454 224 532 166 578 102 L 602 102 C 648 166 726 224 832 256 Z"
                  className="landing-sky-band"
                  fill={demo.sky.mayonShade}
                  stroke="#0F1A38"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                {/* Flat sunlit slope facet reacting to sun side */}
                <path
                  d={mayonLitPath}
                  className="landing-sky-band"
                  fill={demo.sky.mayonLit}
                />
                {/* Crisp ink rim outline over Mayon */}
                <path
                  d="M 348 256 C 454 224 532 166 578 102 L 602 102 C 648 166 726 224 832 256"
                  fill="none"
                  stroke="#0F1A38"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                {/* Flat screen-print cloud ribbon near Mayon summit */}
                <path
                  d="M 548 124 H 662 C 670 124 676 118 676 111 C 676 105 671 100 665 100 H 636 C 633 93 625 89 617 90 C 611 91 607 95 604 100 H 560 C 553 100 548 105 548 112 Z"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="2.5"
                />
              </g>

              {/* 4. Rice fields (flat geometric bands + perspective dikes) */}
              <g>
                <rect
                  x="0"
                  y="256"
                  width={SVG_WIDTH}
                  height="34"
                  className="landing-sky-band"
                  fill={demo.sky.fieldFar}
                />
                <rect
                  x="0"
                  y="290"
                  width={SVG_WIDTH}
                  height="40"
                  className="landing-sky-band"
                  fill={demo.sky.fieldNear}
                />
                {/* Terraced flat sunlit rice stripe */}
                <polygon points="0,276 920,276 920,290 0,290" fill="#2A934E" />
                {/* Crisp perspective paddy lines */}
                <g stroke="#0F1A38" strokeWidth="2">
                  <line x1="0" y1="256" x2={SVG_WIDTH} y2="256" />
                  <line x1="0" y1="276" x2={SVG_WIDTH} y2="276" />
                  <line x1="0" y1="298" x2={SVG_WIDTH} y2="298" />
                  <line x1="160" y1="256" x2="20" y2="330" />
                  <line x1="300" y1="256" x2="180" y2="330" />
                  <line x1="450" y1="256" x2="420" y2="330" />
                  <line x1="600" y1="256" x2="670" y2="330" />
                  <line x1="740" y1="256" x2="880" y2="330" />
                </g>
              </g>

              {/* 5. Swinging palm tree cast shadows on the berm */}
              <g fill="#0F1A38" opacity="0.48">
                <polygon
                  points={`60,326 76,326 ${76 + shadowShift * 0.9},344 ${60 + shadowShift * 0.9},344`}
                />
                <polygon
                  points={`112,326 126,326 ${126 + shadowShift * 0.8},344 ${112 + shadowShift * 0.8},344`}
                />
                <polygon
                  points={`804,326 818,326 ${818 + shadowShift * 0.85},344 ${804 + shadowShift * 0.85},344`}
                />
                <polygon
                  points={`858,326 872,326 ${872 + shadowShift * 0.9},344 ${858 + shadowShift * 0.9},344`}
                />
              </g>

              {/* 6. Coconut palms framing the scene */}
              <g stroke="#0F1A38" strokeWidth="2.5" strokeLinejoin="round">
                {/* Left tall palm */}
                <path
                  d="M 62 328 Q 52 246 78 164 L 90 166 Q 68 246 76 328 Z"
                  fill="#0F1A38"
                />
                <g transform="translate(83,164)">
                  <path d="M 0 0 Q -48 -18 -72 8 Q -38 2 0 4 Z" fill="#197038" />
                  <path d="M 0 0 Q -36 -38 -62 -28 Q -28 -16 0 2 Z" fill="#197038" />
                  <path d="M 0 0 Q -4 -44 -26 -54 Q -10 -24 -2 0 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 34 -42 62 -24 Q 26 -14 0 2 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 52 -16 74 12 Q 36 2 0 4 Z" fill="#197038" />
                  <path d="M 0 2 Q 36 14 48 40 Q 22 20 -2 6 Z" fill="#197038" />
                  <circle cx="-4" cy="7" r="4.5" fill="#F5B818" />
                  <circle cx="5" cy="8" r="4.5" fill="#F5B818" />
                </g>

                {/* Left shorter palm */}
                <path
                  d="M 114 328 Q 124 268 112 214 L 122 214 Q 134 268 126 328 Z"
                  fill="#0F1A38"
                />
                <g transform="translate(117,214) scale(0.76)">
                  <path d="M 0 0 Q -48 -18 -72 8 Q -38 2 0 4 Z" fill="#197038" />
                  <path d="M 0 0 Q -32 -38 -56 -26 Q -24 -14 0 2 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 28 -42 56 -22 Q 24 -12 0 2 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 50 -14 70 14 Q 34 2 0 4 Z" fill="#197038" />
                  <circle cx="0" cy="7" r="4.5" fill="#F5B818" />
                </g>

                {/* Right inner palm */}
                <path
                  d="M 806 328 Q 796 266 812 206 L 822 208 Q 808 266 818 328 Z"
                  fill="#0F1A38"
                />
                <g transform="translate(816,207) scale(0.8)">
                  <path d="M 0 0 Q -50 -16 -72 12 Q -36 2 0 4 Z" fill="#197038" />
                  <path d="M 0 0 Q -34 -40 -58 -24 Q -24 -12 0 2 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 32 -40 58 -24 Q 24 -12 0 2 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 50 -16 72 10 Q 36 2 0 4 Z" fill="#197038" />
                  <circle cx="-2" cy="7" r="4.5" fill="#F5B818" />
                </g>

                {/* Right tall palm */}
                <path
                  d="M 860 328 Q 874 248 848 158 L 836 160 Q 860 248 848 328 Z"
                  fill="#0F1A38"
                />
                <g transform="translate(842,159)">
                  <path d="M 0 0 Q -52 -16 -74 12 Q -36 2 0 4 Z" fill="#197038" />
                  <path d="M 0 0 Q -34 -42 -62 -24 Q -26 -14 0 2 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 4 -44 26 -54 Q 10 -24 2 0 Z" fill="#2A934E" />
                  <path d="M 0 0 Q 36 -38 62 -28 Q 28 -16 0 2 Z" fill="#197038" />
                  <path d="M 0 0 Q 48 -18 72 8 Q 38 2 0 4 Z" fill="#197038" />
                  <path d="M 0 2 Q -36 14 -48 40 Q -22 20 2 6 Z" fill="#197038" />
                  <circle cx="-4" cy="8" r="4.5" fill="#F5B818" />
                  <circle cx="5" cy="7" r="4.5" fill="#F5B818" />
                </g>
              </g>

              {/* 7. Road & dynamic cast shadow under the jeepney */}
              <g>
                {/* Shoulder curb */}
                <rect x="0" y="328" width={SVG_WIDTH} height="14" fill="#FBF4E4" />
                <line x1="0" y1="328" x2={SVG_WIDTH} y2="328" stroke="#0F1A38" strokeWidth="3" />
                {/* Asphalt */}
                <rect x="0" y="342" width={SVG_WIDTH} height="98" fill="#1E2B4F" />
                <line x1="0" y1="342" x2={SVG_WIDTH} y2="342" stroke="#0F1A38" strokeWidth="3" />
                {/* Highway centre dashes */}
                <g fill="#F5B818">
                  <rect x="24" y="406" width="66" height="8" rx="2" />
                  <rect x="136" y="406" width="66" height="8" rx="2" />
                  <rect x="248" y="406" width="66" height="8" rx="2" />
                  <rect x="360" y="406" width="66" height="8" rx="2" />
                  <rect x="472" y="406" width="66" height="8" rx="2" />
                  <rect x="584" y="406" width="66" height="8" rx="2" />
                  <rect x="696" y="406" width="66" height="8" rx="2" />
                  <rect x="808" y="406" width="66" height="8" rx="2" />
                </g>

                {/* Dynamic jeepney cast shadow swinging opposite the sun */}
                <ellipse
                  cx={468 + shadowShift}
                  cy="392"
                  rx={278 * shadowStretch}
                  ry="18"
                  fill="#0F1A38"
                />
              </g>

              {/* 8. BIG SIDE-ON HAND-PAINTED BICOL JEEPNEY */}
              <g>
                {/* Rear step bumper & entry grab handle */}
                <rect
                  x="138"
                  y="356"
                  width="32"
                  height="14"
                  rx="3"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="3"
                />
                <path
                  d="M 156 226 L 156 356"
                  stroke="#F5B818"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                <path
                  d="M 156 226 L 156 356"
                  stroke="#0F1A38"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* Main jeepney body shell */}
                <path
                  d="M 164 366 L 164 214 C 164 202 174 194 188 194 L 614 194 C 632 194 644 205 648 222 L 664 282 L 748 286 C 764 287 776 299 776 315 L 776 366 Z"
                  fill="#1741A8"
                  stroke="#0F1A38"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                />

                {/* Roof rack & painted chili-red roof cap */}
                <path
                  d="M 164 218 C 164 203 174 194 188 194 L 614 194 C 630 194 641 203 646 218 Z"
                  fill="#C42020"
                  stroke="#0F1A38"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                />
                <rect
                  x="196"
                  y="185"
                  width="380"
                  height="9"
                  rx="3"
                  fill="#F5B818"
                  stroke="#0F1A38"
                  strokeWidth="2.5"
                />

                {/* Destination signboard above windshield */}
                <rect
                  x="502"
                  y="198"
                  width="126"
                  height="18"
                  rx="3"
                  fill="#0F1A38"
                />
                <text
                  x="565"
                  y="210.5"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="800"
                  letterSpacing="0.1em"
                  fill="#F5B818"
                >
                  {direction === 'north' ? 'NORTHBOUND' : 'SOUTHBOUND'}
                </text>

                {/* Iconic jeepney hood ornament (stylized silver-cream horse crest) */}
                <path
                  d="M 744 285 L 750 268 L 763 266 L 758 274 L 765 278 L 753 285 Z"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />

                {/* Long painted side livery stripes (loud flat jeepney colour!) */}
                <path
                  d="M 166 320 L 774 320 L 774 336 L 166 336 Z"
                  fill="#F5B818"
                  stroke="#0F1A38"
                  strokeWidth="2.5"
                />
                <path
                  d="M 166 336 L 774 336 L 774 352 L 166 352 Z"
                  fill="#C42020"
                  stroke="#0F1A38"
                  strokeWidth="2.5"
                />
                {/* Hibiscus pink & leaf green jeepney scallop medallions on the body */}
                <polygon
                  points="188,336 224,320 260,336 224,352"
                  fill="#B81F5B"
                  stroke="#0F1A38"
                  strokeWidth="2"
                />
                <polygon
                  points="360,336 396,320 432,336 396,352"
                  fill="#197038"
                  stroke="#0F1A38"
                  strokeWidth="2"
                />
                <polygon
                  points="520,336 556,320 592,336 556,352"
                  fill="#B81F5B"
                  stroke="#0F1A38"
                  strokeWidth="2"
                />
                {/* Hood cream stripe & grille slats */}
                <rect
                  x="664"
                  y="292"
                  width="92"
                  height="18"
                  rx="4"
                  fill="#B81F5B"
                  stroke="#0F1A38"
                  strokeWidth="2.2"
                />
                <rect
                  x="760"
                  y="296"
                  width="14"
                  height="52"
                  rx="3"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="2.5"
                />
                {/* Glowing round headlamp */}
                <circle
                  cx="766"
                  cy="312"
                  r="9"
                  fill="#F5B818"
                  stroke="#0F1A38"
                  strokeWidth="2.5"
                />
                {/* Front chrome-cream bumper */}
                <rect
                  x="756"
                  y="354"
                  width="30"
                  height="14"
                  rx="4"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="3"
                />

                {/* LONG OPEN WINDOW CUTAWAY showing BOTH benches (Left & Right) */}
                <rect
                  x="178"
                  y="222"
                  width="398"
                  height="96"
                  rx="6"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="3.5"
                />
                {/* Deep ceiling overhang shadow inside the open cabin */}
                <rect x="180" y="224" width="394" height="14" fill="#0F1A38" opacity="0.14" />
                {/* Centre aisle divider line separating Left bench (upper) and Right bench (lower) */}
                <line
                  x1="180"
                  y1="270"
                  x2="574"
                  y2="270"
                  stroke="#0F1A38"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                  opacity="0.45"
                />

                {/* Upper row: Left bench (L1–L8) */}
                <JeepneyBenchRow
                  seats={demo.leftSeats}
                  yTop={230}
                  isShadySide={demo.side === 'left'}
                  benchTag="LEFT"
                  tagY={238}
                />

                {/* Lower row: Right bench (R1–R8) */}
                <JeepneyBenchRow
                  seats={demo.rightSeats}
                  yTop={276}
                  isShadySide={demo.side === 'right'}
                  benchTag="RIGHT"
                  tagY={284}
                />

                {/* Front cab window with driver + front passenger */}
                <path
                  d="M 588 222 L 636 222 L 652 284 L 588 284 Z"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                />
                {/* Driver (1A) */}
                <circle
                  cx="612"
                  cy="248"
                  r="8"
                  className="landing-seat-fill"
                  fill={driverColor}
                  stroke="#0F1A38"
                  strokeWidth="2.2"
                />
                <path
                  d="M 599 282 C 599 266 625 266 625 282 Z"
                  className="landing-seat-fill"
                  fill={driverColor}
                  stroke="#0F1A38"
                  strokeWidth="2.2"
                />
                {/* Front window passenger (1C) */}
                <circle
                  cx="631"
                  cy="252"
                  r="6.5"
                  className="landing-seat-fill"
                  fill={frontPassColor}
                  stroke="#0F1A38"
                  strokeWidth="2"
                />
                {/* Steering wheel */}
                <line
                  x1="630"
                  y1="276"
                  x2="642"
                  y2="262"
                  stroke="#0F1A38"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />

                {/* Wheel arches & chunky tyres */}
                <g>
                  {/* Rear wheel */}
                  <path
                    d="M 244 368 A 40 40 0 0 1 324 368 Z"
                    fill="#0F1A38"
                  />
                  <circle
                    cx="284"
                    cy="368"
                    r="33"
                    fill="#0F1A38"
                    stroke="#0F1A38"
                    strokeWidth="3"
                  />
                  <circle
                    cx="284"
                    cy="368"
                    r="18"
                    fill="#F5B818"
                    stroke="#0F1A38"
                    strokeWidth="3"
                  />
                  <circle cx="284" cy="368" r="7" fill="#C42020" stroke="#0F1A38" strokeWidth="2" />

                  {/* Front wheel */}
                  <path
                    d="M 624 368 A 40 40 0 0 1 704 368 Z"
                    fill="#0F1A38"
                  />
                  <circle
                    cx="664"
                    cy="368"
                    r="33"
                    fill="#0F1A38"
                    stroke="#0F1A38"
                    strokeWidth="3"
                  />
                  <circle
                    cx="664"
                    cy="368"
                    r="18"
                    fill="#F5B818"
                    stroke="#0F1A38"
                    strokeWidth="3"
                  />
                  <circle cx="664" cy="368" r="7" fill="#C42020" stroke="#0F1A38" strokeWidth="2" />
                </g>
              </g>

              {/* 9. Interactive Draggable Sun (placed last so pointer grabs never get blocked) */}
              <g
                onPointerDown={handleSkyPointerDown}
                onPointerMove={handleSkyPointerMove}
                onPointerUp={handleSkyPointerUp}
                onPointerCancel={handleSkyPointerUp}
                style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
              >
                {/* Invisible sky-band drag strip so dragging anywhere across the sky moves the sun */}
                <rect x="0" y="0" width={SVG_WIDTH} height="220" fill="transparent" />

                <g transform={`translate(${sunPt.x.toFixed(1)}, ${sunPt.y.toFixed(1)})`}>
                  {/* Crisp flat geometric sunburst rays */}
                  <g transform={`rotate(${sunRotation.toFixed(1)})`}>
                    {SUN_RAY_ANGLES.map((deg) => (
                      <polygon
                        key={deg}
                        points="0,-42 -6,-30 6,-30"
                        fill={demo.sky.sunRay}
                        stroke="#0F1A38"
                        strokeWidth="1.8"
                        strokeLinejoin="round"
                        transform={`rotate(${deg})`}
                      />
                    ))}
                  </g>
                  {/* Sun disc */}
                  <circle
                    r="26"
                    fill={demo.sky.sunDisc}
                    stroke="#0F1A38"
                    strokeWidth="3.5"
                  />
                  <circle
                    r="17"
                    fill="none"
                    stroke="#0F1A38"
                    strokeWidth="2"
                    strokeDasharray="4 4"
                  />
                  {/* Generous touch hit circle */}
                  <circle r="48" fill="transparent" />

                  {/* High-contrast sun badge pill */}
                  <g transform="translate(0, 44)">
                    <rect
                      x="-38"
                      y="-11"
                      width="76"
                      height="22"
                      rx="11"
                      fill="#0F1A38"
                      stroke="#FBF4E4"
                      strokeWidth="2"
                    />
                    <text
                      x="0"
                      y="3.5"
                      textAnchor="middle"
                      fontSize="10.5"
                      fontWeight="800"
                      letterSpacing="0.04em"
                      fill="#FBF4E4"
                    >
                      {hasInteracted ? demo.timeLabel : 'DRAG SUN'}
                    </text>
                  </g>
                </g>
              </g>
            </svg>
          </div>
        </div>

        {/* Tactile Warm Cream control strip anchored below the jeepney */}
        <div className="w-full border-t-3 border-[var(--landing-night)] bg-[var(--landing-cream)] text-[var(--landing-night)]">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6 sm:py-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6 lg:px-8">
            {/* Live advice line + seat colour key */}
            <div className="flex flex-col gap-1.5 lg:max-w-md">
              <p
                aria-live="polite"
                className="landing-display text-lg leading-tight font-extrabold tracking-tight text-[var(--landing-night)] sm:text-xl"
              >
                {demo.adviceLine}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[var(--landing-night)]">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-3.5 rounded-xs border-2 border-[var(--landing-night)] bg-[#2F7D8C]"
                  />
                  Shade
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-3.5 rounded-xs border-2 border-[var(--landing-night)] bg-[var(--landing-mango)]"
                  />
                  Partial sun
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-3.5 rounded-xs border-2 border-[var(--landing-night)] bg-[var(--landing-chili)]"
                  />
                  Direct sun
                </span>
                <span className="text-[var(--landing-night)]/80">Naga · 21 March</span>
              </div>
            </div>

            {/* Labelled sun-time slider (keyboard arrow keys + pointer + touch) */}
            <div className="flex flex-1 flex-col gap-0.5 lg:max-w-sm">
              <div className="flex items-center justify-between text-xs font-bold tracking-wide uppercase">
                <label htmlFor={sliderId} className="text-[var(--landing-night)]">
                  Move the sun (6 AM to 6 PM)
                </label>
                <span className="rounded-sm bg-[var(--landing-night)] px-2 py-0.5 font-extrabold text-[var(--landing-cream)] tabular-nums">
                  {demo.timeLabel}
                </span>
              </div>
              <input
                id={sliderId}
                type="range"
                min={MIN_MINUTES}
                max={MAX_MINUTES}
                step={15}
                value={demo.minutes}
                aria-valuetext={`${demo.timeLabel}, ${demo.adviceLine}`}
                onPointerDown={takeOver}
                onChange={(event) => {
                  takeOver()
                  const next = Number(event.target.value)
                  minutesFloatRef.current = next
                  setMinutes(next)
                }}
                className="landing-slider focus-ink"
              />
            </div>

            {/* Driving north / driving south switch (44px targets) */}
            <div
              role="group"
              aria-label="Jeepney direction"
              className="grid shrink-0 grid-cols-2 rounded-md border-2 border-[var(--landing-night)] bg-[var(--landing-night)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={direction === 'north'}
                onClick={() => setDirection('north')}
                className={`min-h-[44px] cursor-pointer rounded-sm px-3.5 text-sm font-extrabold tracking-tight transition-colors ${
                  direction === 'north'
                    ? 'bg-[var(--landing-mango)] text-[var(--landing-night)]'
                    : 'bg-[var(--landing-night)] text-[var(--landing-cream)] hover:bg-[var(--landing-cobalt)]'
                }`}
              >
                Driving north
              </button>
              <button
                type="button"
                aria-pressed={direction === 'south'}
                onClick={() => setDirection('south')}
                className={`min-h-[44px] cursor-pointer rounded-sm px-3.5 text-sm font-extrabold tracking-tight transition-colors ${
                  direction === 'south'
                    ? 'bg-[var(--landing-mango)] text-[var(--landing-night)]'
                    : 'bg-[var(--landing-night)] text-[var(--landing-cream)] hover:bg-[var(--landing-cobalt)]'
                }`}
              >
                Driving south
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
