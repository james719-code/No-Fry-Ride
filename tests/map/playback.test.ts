import { describe, expect, it } from 'vitest'
import type { Sample } from '@/core/types'
import { phDateTimeToUtcMs } from '@/hooks/phTime'
import {
  advancePlayback,
  formatPhClockTime,
  interpolateHeading,
  interpolateSample,
  PLAYBACK_DURATION_MS,
  REDUCED_MOTION_STEP_MS,
  type PlaybackStepState,
} from '@/hooks/usePlayback'

describe('advancePlayback', () => {
  it('plays any trip length from start to finish in exactly 30 seconds', () => {
    for (const sampleCount of [10, 120, 900]) {
      let state: PlaybackStepState = { elapsedMs: 0, exactIndex: 0, playing: true }

      // Halfway at 15 s
      state = advancePlayback(state, PLAYBACK_DURATION_MS / 2, sampleCount, false)
      expect(state.playing).toBe(true)
      expect(state.exactIndex).toBeCloseTo((sampleCount - 1) / 2, 6)

      // Complete at 30 s
      state = advancePlayback(state, PLAYBACK_DURATION_MS / 2, sampleCount, false)
      expect(state.playing).toBe(false)
      expect(state.exactIndex).toBe(sampleCount - 1)
    }
  })

  it('glides with fractional indices when reduced motion is off', () => {
    const start: PlaybackStepState = { elapsedMs: 0, exactIndex: 0, playing: true }
    const next = advancePlayback(start, 100, 101, false)
    expect(next.playing).toBe(true)
    expect(next.exactIndex).toBeCloseTo((100 / PLAYBACK_DURATION_MS) * 100, 6)
    expect(Number.isInteger(next.exactIndex)).toBe(false)
  })

  it('steps in discrete integer jumps when reduced motion is enabled', () => {
    let state: PlaybackStepState = { elapsedMs: 0, exactIndex: 0, playing: true }

    // Before the first step interval elapses, index stays at 0
    state = advancePlayback(state, REDUCED_MOTION_STEP_MS - 10, 241, true)
    expect(state.exactIndex).toBe(0)
    expect(Number.isInteger(state.exactIndex)).toBe(true)

    // Crossing the step boundary jumps to an integer index
    state = advancePlayback(state, 20, 241, true)
    expect(state.exactIndex).toBeGreaterThan(0)
    expect(Number.isInteger(state.exactIndex)).toBe(true)

    // Every tick across the full 30 seconds produces strictly integer indices
    while (state.playing) {
      state = advancePlayback(state, 50, 241, true)
      expect(Number.isInteger(state.exactIndex)).toBe(true)
    }
    expect(state.exactIndex).toBe(240)
  })

  it('stays stopped when sampleCount <= 1 or already paused', () => {
    const paused: PlaybackStepState = { elapsedMs: 5000, exactIndex: 3, playing: false }
    expect(advancePlayback(paused, 1000, 20, false)).toEqual(paused)

    const single: PlaybackStepState = { elapsedMs: 0, exactIndex: 0, playing: true }
    expect(advancePlayback(single, 1000, 1, false)).toEqual({
      elapsedMs: 0,
      exactIndex: 0,
      playing: false,
    })
  })
})

describe('interpolateHeading & interpolateSample', () => {
  it('interpolates headings along the shortest arc across north (355 -> 5)', () => {
    expect(interpolateHeading(355, 5, 0.5)).toBeCloseTo(0, 6)
    expect(interpolateHeading(5, 355, 0.5)).toBeCloseTo(0, 6)
    expect(interpolateHeading(10, 350, 0.25)).toBeCloseTo(5, 6)
    expect(interpolateHeading(80, 100, 0.5)).toBeCloseTo(90, 6)
  })

  it('smoothly interpolates sample position, heading, time, and distance', () => {
    const samples: Sample[] = [
      {
        lng: 123.0,
        lat: 13.0,
        heading: 350,
        timeMs: 1000,
        durationS: 15,
        distanceM: 0,
        ferry: false,
      },
      {
        lng: 123.2,
        lat: 13.4,
        heading: 10,
        timeMs: 2000,
        durationS: 15,
        distanceM: 100,
        ferry: true,
      },
    ]

    const mid = interpolateSample(samples, 0.5)
    expect(mid).not.toBeNull()
    expect(mid?.lng).toBeCloseTo(123.1, 6)
    expect(mid?.lat).toBeCloseTo(13.2, 6)
    expect(mid?.heading).toBeCloseTo(0, 6)
    expect(mid?.timeMs).toBeCloseTo(1500, 6)
    expect(mid?.distanceM).toBeCloseTo(50, 6)

    expect(interpolateSample([], 0)).toBeNull()
  })
})

describe('formatPhClockTime', () => {
  it('formats 12-hour Philippine time matching the planner ("7:45 AM")', () => {
    expect(formatPhClockTime(phDateTimeToUtcMs('2026-12-29', '07:45')!)).toBe('7:45 AM')
    expect(formatPhClockTime(phDateTimeToUtcMs('2026-12-29', '00:00')!)).toBe('12:00 AM')
    expect(formatPhClockTime(phDateTimeToUtcMs('2026-12-29', '12:00')!)).toBe('12:00 PM')
    expect(formatPhClockTime(phDateTimeToUtcMs('2026-12-29', '12:30')!)).toBe('12:30 PM')
    expect(formatPhClockTime(phDateTimeToUtcMs('2026-12-29', '15:05')!)).toBe('3:05 PM')
    expect(formatPhClockTime(phDateTimeToUtcMs('2026-12-29', '23:59')!)).toBe('11:59 PM')
  })
})
