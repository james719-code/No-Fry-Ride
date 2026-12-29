import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { Pause, Play } from 'lucide-react'
import type { TripPlan } from '@/core/api'
import {
  formatPhClockTime,
  interpolateSample,
  type PlaybackController,
} from '@/hooks/usePlayback'
import {
  exposureToStep,
  getExposureStatus,
  resolveSeatExposure,
  type ExposureStep,
} from '@/map/routeLayer'

export interface TimelineProps {
  plan: TripPlan
  seatId: string | null
  playback: PlaybackController
}

interface StripRun {
  startIndex: number
  count: number
  step: ExposureStep | null
  ferry: boolean
}

function buildStripRuns(
  plan: TripPlan,
  exposures: readonly number[],
): StripRun[] {
  const samples = plan.samples
  if (samples.length === 0) return []

  const runs: StripRun[] = []
  let runStart = 0
  let curFerry = samples[0].ferry
  let curStep: ExposureStep | null = curFerry ? null : exposureToStep(exposures[0] ?? 0)

  for (let i = 1; i < samples.length; i++) {
    const ferry = samples[i].ferry
    const step: ExposureStep | null = ferry ? null : exposureToStep(exposures[i] ?? 0)
    if (ferry !== curFerry || step !== curStep) {
      runs.push({
        startIndex: runStart,
        count: i - runStart,
        step: curStep,
        ferry: curFerry,
      })
      runStart = i
      curFerry = ferry
      curStep = step
    }
  }

  runs.push({
    startIndex: runStart,
    count: samples.length - runStart,
    step: curStep,
    ferry: curFerry,
  })

  return runs
}

export function Timeline({ plan, seatId, playback }: TimelineProps) {
  const samples = plan.samples
  const sampleCount = samples.length
  const maxIndex = Math.max(0, sampleCount - 1)

  const exposures = useMemo(
    () => resolveSeatExposure(plan, seatId),
    [plan, seatId],
  )
  const stripRuns = useMemo(
    () => buildStripRuns(plan, exposures),
    [plan, exposures],
  )

  const rangeRef = useRef<HTMLInputElement | null>(null)
  const playheadRef = useRef<HTMLDivElement | null>(null)
  const timeRef = useRef<HTMLSpanElement | null>(null)
  const statusTextRef = useRef<HTMLSpanElement | null>(null)
  const statusDotRef = useRef<HTMLSpanElement | null>(null)

  // Keep DOM indicators synced imperatively during playback without React re-renders
  useEffect(() => {
    const applyPosition = (exactIndex: number) => {
      if (sampleCount === 0) return
      const clamped = Math.max(0, Math.min(maxIndex, exactIndex))
      const discrete = Math.round(clamped)
      const pct = maxIndex > 0 ? (clamped / maxIndex) * 100 : 0

      if (playheadRef.current) {
        playheadRef.current.style.left = `${pct}%`
      }
      if (rangeRef.current) {
        rangeRef.current.value = String(discrete)
      }

      const sample = interpolateSample(samples, clamped) ?? samples[discrete]
      if (!sample) return

      const clockTime = formatPhClockTime(sample.timeMs)
      if (timeRef.current) {
        timeRef.current.textContent = clockTime
      }

      const exp = exposures[discrete] ?? 0
      const status = getExposureStatus(sample.ferry, exp)
      if (statusTextRef.current) {
        statusTextRef.current.textContent = status.label
      }
      if (statusDotRef.current) {
        statusDotRef.current.style.backgroundColor = status.colorVar
      }
      if (rangeRef.current) {
        rangeRef.current.setAttribute(
          'aria-valuetext',
          `${clockTime}, ${status.label.toLowerCase()}`,
        )
      }
    }

    applyPosition(playback.getExactIndex())
    return playback.subscribe(applyPosition)
  }, [playback, samples, sampleCount, maxIndex, exposures])

  if (sampleCount === 0) return null

  const initialIdx = Math.max(0, Math.min(maxIndex, playback.index))
  const initialSample = samples[initialIdx]
  const initialClockTime = formatPhClockTime(initialSample.timeMs)
  const initialStatus = getExposureStatus(
    initialSample.ferry,
    exposures[initialIdx] ?? 0,
  )
  const initialPct = maxIndex > 0 ? (initialIdx / maxIndex) * 100 : 0
  const startClockTime = formatPhClockTime(samples[0].timeMs)
  const endClockTime = formatPhClockTime(samples[maxIndex].timeMs)

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    const bigStep = Math.max(1, Math.round(sampleCount * 0.1))

    if (event.key === ' ') {
      if ((event.target as HTMLElement).tagName === 'BUTTON') return
      event.preventDefault()
      playback.toggle()
      return
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      playback.step(event.shiftKey ? -bigStep : -1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      playback.step(event.shiftKey ? bigStep : 1)
    } else if (event.key === 'PageDown') {
      event.preventDefault()
      playback.step(-bigStep)
    } else if (event.key === 'PageUp') {
      event.preventDefault()
      playback.step(bigStep)
    } else if (event.key === 'Home') {
      event.preventDefault()
      if (playback.playing) playback.pause()
      playback.seek(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      if (playback.playing) playback.pause()
      playback.seek(maxIndex)
    }
  }

  return (
    <section
      aria-label="Trip playback timeline"
      onKeyDown={handleKeyDown}
      className="pointer-events-auto flex w-full max-w-[640px] items-center gap-2 rounded-lg border border-border bg-card p-1 pr-2.5 text-card-foreground shadow-sm md:gap-3 md:px-3 md:py-2"
    >
      <button
        type="button"
        onClick={playback.toggle}
        aria-label={playback.playing ? 'Pause trip playback' : 'Play trip playback'}
        aria-pressed={playback.playing}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-secondary-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {playback.playing ? (
          <Pause className="size-4" aria-hidden="true" />
        ) : (
          <Play className="size-4 translate-x-px" aria-hidden="true" />
        )}
      </button>

      {/* Slim single row on phones (<768px): slider + time/status on one line; roomier stacked bar on desktop */}
      <div className="flex min-w-0 flex-1 items-center gap-2 md:flex-col md:items-stretch md:gap-1">
        <div className="order-2 flex shrink-0 items-center gap-1.5 text-[11px] whitespace-nowrap md:order-1 md:justify-between md:gap-2 md:text-xs">
          <div className="flex items-center gap-1.5 md:gap-2">
            <span
              ref={timeRef}
              className="font-semibold tabular-nums text-foreground"
            >
              {initialClockTime}
            </span>
            <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-background px-1.5 py-0.5 font-medium text-foreground md:gap-1.5">
              <span
                ref={statusDotRef}
                aria-hidden="true"
                className="inline-block size-2 shrink-0 rounded-full"
                style={{ backgroundColor: initialStatus.colorVar }}
              />
              <span ref={statusTextRef}>{initialStatus.label}</span>
            </span>
          </div>

          <span className="hidden text-muted-foreground tabular-nums md:inline">
            {startClockTime}–{endClockTime}
          </span>
        </div>

        {/* 5-step coloured exposure strip + accessible range slider */}
        <div className="relative order-1 flex h-7 min-w-[64px] flex-1 items-center md:order-2 md:flex-none">
          <input
            ref={rangeRef}
            type="range"
            min={0}
            max={maxIndex}
            step={1}
            defaultValue={initialIdx}
            aria-label="Trip timeline"
            aria-valuemin={0}
            aria-valuemax={maxIndex}
            aria-valuenow={initialIdx}
            aria-valuetext={`${initialClockTime}, ${initialStatus.label.toLowerCase()}`}
            onChange={(event) => {
              const next = Number(event.target.value)
              if (playback.playing) playback.pause()
              playback.seek(next)
            }}
            className="peer absolute -inset-y-2 inset-x-0 z-10 m-0 h-11 w-full cursor-pointer opacity-0"
          />

          <svg
            aria-hidden="true"
            viewBox={`0 0 ${sampleCount} 10`}
            preserveAspectRatio="none"
            className="pointer-events-none h-2.5 w-full overflow-hidden rounded-full border border-border peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card"
          >
            <defs>
              <pattern
                id="timeline-ferry-hatch"
                width="1.5"
                height="10"
                patternUnits="userSpaceOnUse"
              >
                <rect width="0.8" height="10" fill="var(--muted-foreground)" />
                <rect x="0.8" width="0.7" height="10" fill="var(--muted)" />
              </pattern>
            </defs>
            {stripRuns.map((run) => (
              <rect
                key={run.startIndex}
                x={run.startIndex}
                y={0}
                width={run.count}
                height={10}
                fill={
                  run.ferry || run.step === null
                    ? 'url(#timeline-ferry-hatch)'
                    : `var(--exposure-${run.step})`
                }
              />
            ))}
          </svg>

          <div
            ref={playheadRef}
            aria-hidden="true"
            style={{ left: `${initialPct}%` }}
            className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-foreground bg-card shadow-xs peer-focus-visible:scale-110 peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
          />
        </div>
      </div>
    </section>
  )
}
