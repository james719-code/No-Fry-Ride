import { describe, expect, it } from 'vitest'
import type { Sample } from '@/core/types'
import { boxShadow } from '@/map/shadow'
import { readSun } from '@/map/sunReading'
import { blendCamera, easeBearing, playbackRate, shortestTurn } from '@/map/views'

describe('map views', () => {
  it('turns the short way round', () => {
    expect(shortestTurn(350, 10)).toBe(20)
    expect(shortestTurn(10, 350)).toBe(-20)
    expect(easeBearing(350, 10, 60_000)).toBeCloseTo(370, 6)
    expect(easeBearing(350, 10, 0)).toBe(350)
  })

  it('glides exactly from one camera to the other', () => {
    const a = { center: [123, 13] as [number, number], zoom: 9, pitch: 50, bearing: 350 }
    const b = { center: [124, 14] as [number, number], zoom: 17, pitch: 73, bearing: 10 }
    expect(blendCamera(a, b, 0)).toEqual(a)
    expect(blendCamera(a, b, 1)).toEqual({ ...b, bearing: 370 })
    // It is nearly over the vehicle before it has finished dropping
    expect(blendCamera(a, b, 0.5).center[0]).toBeGreaterThan(123.9)
  })

  it('plays slower the closer the view, within limits', () => {
    expect(playbackRate('route', 150_000)).toBe(1)
    expect(playbackRate('follow', 150_000)).toBeCloseTo(0.3, 5)
    expect(playbackRate('roof', 150_000)).toBeCloseTo(0.1, 5)
    expect(playbackRate('roof', 2_000)).toBe(1)
  })
})

describe('vehicle shadow', () => {
  const box = { width: 2, front: 5, back: 5, height: 3 }
  it('falls on the side away from the sun', () => {
    const right = boxShadow(box, [Math.SQRT1_2, 0, Math.SQRT1_2])
    expect(Math.min(...right.map((p) => p[0]))).toBeCloseTo(-1 - 3, 6)
    expect(Math.max(...right.map((p) => p[0]))).toBeCloseTo(1, 6)
  })
  it('sits under the vehicle at noon and is gone at night', () => {
    expect(boxShadow(box, [0, 0, 1])).toHaveLength(4)
    expect(boxShadow(box, [1, 0, -0.1])).toEqual([])
  })
})

describe('sun dial', () => {
  const at = (iso: string, extra: Partial<Sample> = {}): Sample => ({
    lng: 123.2, lat: 13.6, heading: 0, timeMs: Date.parse(`${iso}+08:00`), durationS: 15, distanceM: 0, ferry: false, ...extra,
  })
  it('puts the morning sun on the right of a northbound vehicle', () => {
    const reading = readSun(at('2026-03-20T08:00'))
    expect(reading.side).toBe('Sun from the right')
    expect(reading.height).toMatch(/^\d+° high$/)
    expect(reading.dot!.x).toBeGreaterThan(36)
  })
  it('says when there is no sun to show', () => {
    expect(readSun(at('2026-03-20T22:00'))).toMatchObject({ side: 'No sun now', dot: null })
    expect(readSun(at('2026-03-20T08:00', { ferry: true })).height).toBe('Ferry')
    expect(readSun(at('2026-03-20T08:00', { openSky: 0 }))).toMatchObject({ side: 'Behind a mountain', hidden: true })
  })
})
