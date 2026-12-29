import { useCallback, useEffect, useRef, useState } from 'react'
import type { Sample } from '@/core/types'
import { PH_OFFSET_MS } from '@/hooks/phTime'

/** Whole trip plays from start to finish in 30 seconds regardless of trip length. */
export const PLAYBACK_DURATION_MS = 30_000

/** Interval between discrete sample jumps when prefers-reduced-motion is enabled. */
export const REDUCED_MOTION_STEP_MS = 250

const MAX_FRAME_DELTA_MS = 250

/**
 * Formats a UTC epoch timestamp as 12-hour Philippine clock time (UTC+8),
 * e.g. `"7:45 AM"` or `"12:05 PM"`, matching the trip planner summary.
 */
export function formatPhClockTime(utcMs: number): string {
  const shifted = new Date(utcMs + PH_OFFSET_MS)
  const hours24 = shifted.getUTCHours()
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0')
  const period = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}:${minutes} ${period}`
}

export interface PlaybackStepState {
  elapsedMs: number
  exactIndex: number
  playing: boolean
}

export type PlaybackFrameListener = (exactIndex: number) => void

export interface PlaybackController {
  /** Discrete sample index (committed on seek, step, pause, finish, or reset). */
  index: number
  playing: boolean
  reducedMotion: boolean
  play: () => void
  pause: () => void
  toggle: () => void
  seek: (nextIndex: number) => void
  step: (delta: number) => void
  /** Slows playback for close-up views; 1 plays the whole trip in 30 seconds. */
  setRate: (rate: number) => void
  getExactIndex: () => number
  subscribe: (listener: PlaybackFrameListener) => () => void
}

/**
 * Pure playback advancement function.
 * - Full trip always completes in `PLAYBACK_DURATION_MS` (30 s) for any sample count.
 * - When `reducedMotion` is false, `exactIndex` glides continuously.
 * - When `reducedMotion` is true, `exactIndex` steps in integer jumps every `REDUCED_MOTION_STEP_MS`.
 */
export function advancePlayback(
  state: PlaybackStepState,
  deltaMs: number,
  sampleCount: number,
  reducedMotion: boolean,
): PlaybackStepState {
  if (!state.playing || sampleCount <= 1) {
    const clamped =
      sampleCount <= 1
        ? 0
        : Math.max(0, Math.min(sampleCount - 1, state.exactIndex))
    return {
      elapsedMs: state.elapsedMs,
      exactIndex: clamped,
      playing: false,
    }
  }

  const maxIndex = sampleCount - 1
  const dt = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0
  const nextElapsed = state.elapsedMs + dt

  if (nextElapsed >= PLAYBACK_DURATION_MS) {
    return {
      elapsedMs: PLAYBACK_DURATION_MS,
      exactIndex: maxIndex,
      playing: false,
    }
  }

  if (reducedMotion) {
    const steppedMs =
      Math.floor(nextElapsed / REDUCED_MOTION_STEP_MS) * REDUCED_MOTION_STEP_MS
    const discreteIndex = Math.round(
      (steppedMs / PLAYBACK_DURATION_MS) * maxIndex,
    )
    return {
      elapsedMs: nextElapsed,
      exactIndex: Math.max(0, Math.min(maxIndex, discreteIndex)),
      playing: true,
    }
  }

  const exactIndex = (nextElapsed / PLAYBACK_DURATION_MS) * maxIndex
  return {
    elapsedMs: nextElapsed,
    exactIndex: Math.max(0, Math.min(maxIndex, exactIndex)),
    playing: true,
  }
}

/** Shortest-angle interpolation between two compass headings in degrees [0, 360). */
export function interpolateHeading(h0: number, h1: number, t: number): number {
  const delta = (((h1 - h0) % 360) + 540) % 360 - 180
  const result = (((h0 + delta * t) % 360) + 360) % 360
  return result === 360 ? 0 : result
}

/**
 * Interpolates a continuous `Sample` at a fractional index for smooth gliding
 * between discrete samples.
 */
export function interpolateSample(
  samples: readonly Sample[],
  exactIndex: number,
): Sample | null {
  const count = samples.length
  if (count === 0) return null
  if (count === 1) return samples[0]

  const clamped = Math.max(0, Math.min(count - 1, exactIndex))
  const i0 = Math.floor(clamped)
  const i1 = Math.min(count - 1, i0 + 1)
  const t = clamped - i0

  if (t <= 1e-6 || i0 === i1) {
    return samples[i0]
  }
  if (t >= 1 - 1e-6) {
    return samples[i1]
  }

  const a = samples[i0]
  const b = samples[i1]
  return {
    lng: a.lng + (b.lng - a.lng) * t,
    lat: a.lat + (b.lat - a.lat) * t,
    heading: interpolateHeading(a.heading, b.heading, t),
    timeMs: a.timeMs + (b.timeMs - a.timeMs) * t,
    durationS: t < 0.5 ? a.durationS : b.durationS,
    distanceM: a.distanceM + (b.distanceM - a.distanceM) * t,
    ferry: t < 0.5 ? a.ferry : b.ferry,
    openSky: (a.openSky ?? 1) * (1 - t) + (b.openSky ?? 1) * t,
    ...(a.lit !== undefined && { lit: a.lit }),
    slope: (a.slope ?? 0) * (1 - t) + (b.slope ?? 0) * t,
  }
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Manages trip timeline playback without triggering React state updates on animation frames.
 * Subscribers (such as MapView and Timeline DOM refs) receive frame updates imperatively.
 */
export function usePlayback(
  sampleCount: number,
  resetKey?: unknown,
): PlaybackController {
  const [session, setSession] = useState<{
    sampleCount: number
    resetKey: unknown
    index: number
    playing: boolean
  }>({
    sampleCount,
    resetKey,
    index: 0,
    playing: false,
  })
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotion)

  const isCurrentSession =
    session.sampleCount === sampleCount && session.resetKey === resetKey
  const index = isCurrentSession ? session.index : 0
  const playing = isCurrentSession ? session.playing : false

  const stateRef = useRef<PlaybackStepState>({
    elapsedMs: 0,
    exactIndex: 0,
    playing: false,
  })
  const sampleCountRef = useRef(sampleCount)
  const resetKeyRef = useRef(resetKey)
  const reducedMotionRef = useRef(reducedMotion)
  const listenersRef = useRef<Set<PlaybackFrameListener>>(new Set())
  const rafIdRef = useRef<number | null>(null)
  const rateRef = useRef(1)

  const notify = useCallback((exactIndex: number) => {
    for (const listener of listenersRef.current) {
      listener(exactIndex)
    }
  }, [])

  const stopRaf = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
  }, [])

  // Track system prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches
      setReducedMotion(event.matches)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Keep refs synchronized with latest props and reset imperative playback when trip changes
  useEffect(() => {
    reducedMotionRef.current = reducedMotion
  }, [reducedMotion])

  useEffect(() => {
    sampleCountRef.current = sampleCount
    resetKeyRef.current = resetKey
    stopRaf()
    stateRef.current = { elapsedMs: 0, exactIndex: 0, playing: false }
    notify(0)
  }, [sampleCount, resetKey, stopRaf, notify])

  // Animation loop: mutates refs & notifies subscribers with zero per-frame React state updates
  useEffect(() => {
    if (!playing || sampleCount <= 1) {
      stopRaf()
      return
    }

    let lastTimestamp: number | null = null
    let lastNotifiedIndex = stateRef.current.exactIndex

    const tick = (now: number) => {
      if (!stateRef.current.playing) return

      const deltaMs =
        lastTimestamp === null
          ? 0
          : Math.min(MAX_FRAME_DELTA_MS, Math.max(0, now - lastTimestamp))
      lastTimestamp = now

      const next = advancePlayback(
        stateRef.current,
        deltaMs * rateRef.current,
        sampleCountRef.current,
        reducedMotionRef.current,
      )
      stateRef.current = next

      if (next.exactIndex !== lastNotifiedIndex) {
        lastNotifiedIndex = next.exactIndex
        notify(next.exactIndex)
      }

      if (next.playing) {
        rafIdRef.current = requestAnimationFrame(tick)
      } else {
        rafIdRef.current = null
        // Commit final index and stopped state once when reaching the end.
        setSession({
          sampleCount: sampleCountRef.current,
          resetKey: resetKeyRef.current,
          index: Math.round(next.exactIndex),
          playing: false,
        })
      }
    }

    rafIdRef.current = requestAnimationFrame(tick)
    return () => {
      stopRaf()
    }
  }, [playing, sampleCount, stopRaf, notify])

  const seek = useCallback(
    (nextIndex: number) => {
      const count = sampleCountRef.current
      const maxIndex = Math.max(0, count - 1)
      const clamped = Math.max(0, Math.min(maxIndex, Math.round(nextIndex)))
      const elapsedMs =
        maxIndex > 0 ? (clamped / maxIndex) * PLAYBACK_DURATION_MS : 0

      stateRef.current = {
        elapsedMs,
        exactIndex: clamped,
        playing: stateRef.current.playing,
      }
      setSession({
        sampleCount: count,
        resetKey: resetKeyRef.current,
        index: clamped,
        playing: stateRef.current.playing,
      })
      notify(clamped)
    },
    [notify],
  )

  const pause = useCallback(() => {
    stopRaf()
    const committed = Math.round(stateRef.current.exactIndex)
    stateRef.current = {
      ...stateRef.current,
      exactIndex: committed,
      playing: false,
    }
    setSession({
      sampleCount: sampleCountRef.current,
      resetKey: resetKeyRef.current,
      index: committed,
      playing: false,
    })
    notify(committed)
  }, [stopRaf, notify])

  const play = useCallback(() => {
    const count = sampleCountRef.current
    if (count <= 1) return

    const maxIndex = count - 1
    let current = stateRef.current.exactIndex
    let elapsedMs = stateRef.current.elapsedMs

    // Restart from the beginning if already at the end
    if (current >= maxIndex - 0.001) {
      current = 0
      elapsedMs = 0
      notify(0)
    } else {
      elapsedMs = (current / maxIndex) * PLAYBACK_DURATION_MS
    }

    stateRef.current = {
      elapsedMs,
      exactIndex: current,
      playing: true,
    }
    setSession({
      sampleCount: count,
      resetKey: resetKeyRef.current,
      index: Math.round(current),
      playing: true,
    })
  }, [notify])

  const toggle = useCallback(() => {
    if (stateRef.current.playing) {
      pause()
    } else {
      play()
    }
  }, [pause, play])

  const step = useCallback(
    (delta: number) => {
      if (stateRef.current.playing) {
        stopRaf()
        stateRef.current.playing = false
      }
      const base = Math.round(stateRef.current.exactIndex)
      seek(base + delta)
    },
    [seek, stopRaf],
  )

  const setRate = useCallback((rate: number) => {
    rateRef.current = rate
  }, [])

  const getExactIndex = useCallback(() => stateRef.current.exactIndex, [])

  const subscribe = useCallback((listener: PlaybackFrameListener) => {
    listenersRef.current.add(listener)
    return () => {
      listenersRef.current.delete(listener)
    }
  }, [])

  return {
    index,
    playing,
    reducedMotion,
    play,
    pause,
    toggle,
    seek,
    step,
    setRate,
    getExactIndex,
    subscribe,
  }
}
