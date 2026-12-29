import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createHeightReader, mountainMinutes, mountainTiles, openSkyAlong } from '@/core/mountains'
import { sunPosition } from '@/core/sun'
import type { Sample } from '@/core/types'
import { decodeTerrainPng } from '@/workers/terrainTiles'

const at = (iso: string, lng: number, lat: number, extra: Partial<Sample> = {}): Sample => ({
  lng, lat, heading: 0, timeMs: Date.parse(`${iso}+08:00`), durationS: 60, distanceM: 0, ferry: false, ...extra,
})
const LNG = 123.5
const LAT = 13.4
const KM = 1 / 111.32

/** A long north-south wall, `km` east of the test point (negative is west). */
const wall = (km: number, height: number) => (lng: number) =>
  Math.abs((lng - LNG) * Math.cos((LAT * Math.PI) / 180) - km * KM) < 0.5 * KM ? height : 0

const morning = at('2026-03-20T07:00', LNG, LAT)
const evening = at('2026-03-20T17:00', LNG, LAT)

describe('mountain shade', () => {
  it('hides the sun only when the mountain is on the sunny side', () => {
    expect(openSkyAlong([morning, evening], wall(4, 2000))).toEqual([0, 1])
    expect(openSkyAlong([morning, evening], wall(-4, 2000))).toEqual([1, 0])
  })

  it('compares the skyline with the height of the sun', () => {
    const { elevation } = sunPosition(morning.timeMs, LNG, LAT)
    const needed = 3500 * Math.tan((elevation * Math.PI) / 180)
    expect(openSkyAlong([morning], wall(4, needed * 1.15))).toEqual([0])
    expect(openSkyAlong([morning], wall(4, needed * 0.85))).toEqual([1])
  })

  it('ignores ferries, night, midday and land within 500 m', () => {
    const others = [
      { ...morning, ferry: true },
      at('2026-03-20T22:00', LNG, LAT),
      at('2026-03-20T12:00', LNG, LAT),
    ]
    expect(openSkyAlong(others, wall(4, 2000))).toEqual([1, 1, 1])
    expect(openSkyAlong([morning], wall(0, 0))).toEqual([1])
    expect(openSkyAlong([morning], (lng) => (Math.abs(lng - LNG) < 0.4 * KM && lng > LNG + 0.1 * KM ? 900 : 0))).toEqual([1])
  })

  it('counts minutes behind a mountain', () => {
    expect(mountainMinutes([{ ...morning, openSky: 0 }, { ...morning, openSky: 0.8 }, morning])).toBe(1)
  })
})

describe.runIf(fs.existsSync('public/map/terrain/10'))('with the real terrain', () => {
  const sky = async (samples: Sample[]) => {
    const tiles = new Map<string, Float32Array>()
    for (const key of mountainTiles(samples)) {
      const file = `public/map/terrain/10/${key}.png`
      if (!fs.existsSync(file)) continue
      const bytes = fs.readFileSync(file)
      tiles.set(key, await decodeTerrainPng(new Uint8Array(bytes).buffer))
    }
    return openSkyAlong(samples, createHeightReader(tiles))
  }

  it('Mayon hides the late sun east of it and the early sun west of it', async () => {
    // Points 9 km east and west of the crater, at its latitude in late March
    const east = 123.685 + 0.083
    const west = 123.685 - 0.083
    expect(
      await sky([
        at('2026-03-20T17:10', east, 13.257),
        at('2026-03-20T07:00', east, 13.257),
        at('2026-03-20T06:30', west, 13.257),
        at('2026-03-20T16:00', west, 13.257),
      ]),
    ).toEqual([0, 1, 0, 1])
  })
})
