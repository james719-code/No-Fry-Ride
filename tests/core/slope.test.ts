import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseRoadHeights, parseRoads } from '@/core/roads'
import { createRouter } from '@/core/routing'
import { buildSamples } from '@/core/samples'
import { addSlopes } from '@/core/slope'
import { sunVector } from '@/core/sun'
import type { LngLat, Route } from '@/core/types'

const DEG = Math.PI / 180

/** A straight road north, one point every 100 m, with the given heights. */
function road(heights: number[], ferry = false): Route {
  const n = heights.length - 1
  return {
    coords: heights.map((_, i): LngLat => [123.5, 13.4 + (i * 100) / 111195]),
    durations: Array(n).fill(10),
    ferry: Array(n).fill(ferry),
    distanceM: n * 100,
    durationS: n * 10,
    heights,
  }
}
const slopes = (route: Route) => {
  const samples = buildSamples(route, 0, 1)
  addSlopes(samples, route)
  return samples.map((s) => s.slope)
}
const ramp = (rise: number) => Array.from({ length: 21 }, (_, i) => 200 + i * rise)

describe('road slope', () => {
  it('is positive uphill, negative downhill and zero on the flat', () => {
    for (const rise of [8, -8, 0]) {
      for (const slope of slopes(road(ramp(rise)))) expect(slope).toBeCloseTo(rise / 100, 2)
    }
  })

  it('smooths out a single wrong height and never exceeds a drivable slope', () => {
    const bump = ramp(0)
    bump[10] += 6
    expect(Math.max(...slopes(road(bump)).map((s) => Math.abs(s!)))).toBeLessThan(0.04)
    expect(Math.max(...slopes(road(ramp(60))).map((s) => s!))).toBe(0.18)
  })

  it('leaves ferries and roads without heights level', () => {
    expect(slopes(road(ramp(8), true)).every((s) => s === undefined)).toBe(true)
    expect(slopes({ ...road(ramp(8)), heights: undefined }).every((s) => s === undefined)).toBe(true)
  })
})

describe('sun direction on a slope', () => {
  const height = (v: readonly number[]) => Math.asin(v[2]) / DEG
  const slope = Math.tan(6 * DEG)

  it('lowers a sun ahead when climbing and raises it when descending', () => {
    const ahead = { azimuth: 0, elevation: 30 }
    expect(height(sunVector(ahead, 0, slope))).toBeCloseTo(24, 6)
    expect(height(sunVector(ahead, 0, -slope))).toBeCloseTo(36, 6)
    expect(height(sunVector(ahead, 180, slope))).toBeCloseTo(36, 6)
  })

  it('keeps left and right, and stays a unit vector', () => {
    const side = sunVector({ azimuth: 90, elevation: 30 }, 0, slope)
    expect(side[0]).toBeCloseTo(Math.cos(30 * DEG), 9)
    expect(Math.hypot(...side)).toBeCloseTo(1, 9)
  })

  it('does not turn night into day', () => {
    expect(sunVector({ azimuth: 0, elevation: -2 }, 0, -slope)[2]).toBeLessThan(0)
  })
})

describe('road heights file', () => {
  it('is used only when it matches the road file', () => {
    const buffer = new ArrayBuffer(8)
    new DataView(buffer).setUint32(0, 2, true)
    new Uint16Array(buffer, 4).set([55, 1234])
    expect([...parseRoadHeights(buffer, 2)!]).toEqual([55, 1234])
    expect(parseRoadHeights(buffer, 3)).toBeUndefined()
  })

  const files = ['public/map/roads.bin', 'public/map/road-heights.bin']
  it.runIf(files.every((f) => fs.existsSync(f)))('gives a hilly road its hills, the same both ways', () => {
    const [roads, heights] = files.map((f) => new Uint8Array(fs.readFileSync(f)).buffer)
    const graph = parseRoads(roads)
    graph.pointHeight = parseRoadHeights(heights, graph.pointLng.length)
    const router = createRouter(graph)
    const naga: LngLat = [123.1814, 13.6218]
    const caramoan: LngLat = [123.8628, 13.7707]
    const there = router.route(naga, caramoan)
    const back = router.route(caramoan, naga)
    expect(there.heights).toHaveLength(there.coords.length)
    expect(there.heights![0]).toBeLessThan(20)
    expect(Math.max(...there.heights!)).toBeGreaterThan(200)
    expect(Math.max(...back.heights!)).toBeCloseTo(Math.max(...there.heights!), 0)
  })
})
