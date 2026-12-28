import { describe, expect, it } from 'vitest'
import { TripError } from '../../src/core/api'
import { parseRoads, type RoadGraph } from '../../src/core/roads'
import { createRouter } from '../../src/core/routing'
import type { LngLat } from '../../src/core/types'

type E = { a: number; b: number; s: number; flags?: number; via?: LngLat[] }
const FWD = 1, BACK = 2, FERRY = 4, BOTH = 3
const metres = (p: LngLat, q: LngLat) => Math.hypot((q[0] - p[0]) * 111195 * Math.cos((p[1] * Math.PI) / 180), (q[1] - p[1]) * 111195)

/** Writes a buffer exactly as docs/agy/road-file.md describes. */
function encode(nodes: LngLat[], edges: E[], bans: [number, number, number][] = []): ArrayBuffer {
  const shapes = edges.map((e) => [nodes[e.a], ...(e.via ?? []), nodes[e.b]])
  const points = shapes.flat()
  const starts = [0]
  shapes.forEach((s) => starts.push(starts[starts.length - 1] + s.length))
  let head = JSON.stringify({ version: 1, nodes: nodes.length, edges: edges.length, points: points.length, restrictions: bans.length })
  while ((4 + head.length) % 4) head += ' '
  const words = [
    nodes.map((n) => n[0] * 1e6), nodes.map((n) => n[1] * 1e6), edges.map((e) => e.a), edges.map((e) => e.b), starts,
    shapes.map((s) => 10 * s.slice(1).reduce((t, p, i) => t + metres(s[i], p), 0)), edges.map((e) => e.s * 10),
    points.map((p) => p[0] * 1e6), points.map((p) => p[1] * 1e6), bans.flat(),
  ].flat().map(Math.round)
  const buf = new ArrayBuffer(4 + head.length + words.length * 4 + edges.length)
  new DataView(buf).setUint32(0, head.length, true)
  new Uint8Array(buf, 4, head.length).set(new TextEncoder().encode(head))
  new Int32Array(buf, 4 + head.length, words.length).set(words)
  new Uint8Array(buf, 4 + head.length + words.length * 4).set(edges.map((e) => e.flags ?? BOTH))
  return buf
}
const graph = (n: LngLat[], e: E[], b?: [number, number, number][]): RoadGraph => parseRoads(encode(n, e, b))
const code = (f: () => unknown) => { try { f() } catch (e) { return e instanceof TripError ? e.code : String(e) } return 'no error' }

// 0 --- 1 --- 2      a square block; the bottom road 0-3-2 is slower
//  \--- 3 ---/
const N: LngLat[] = [[123.0, 13.0], [123.01, 13.0], [123.02, 13.0], [123.01, 12.99]]
const top: E[] = [{ a: 0, b: 1, s: 60 }, { a: 1, b: 2, s: 60 }]
const bottom: E[] = [{ a: 0, b: 3, s: 100 }, { a: 3, b: 2, s: 100 }]

describe('parseRoads', () => {
  it('reads counts and coordinates', () => {
    const g = graph(N, [...top, ...bottom])
    expect(g.nodeLng.length).toBe(4)
    expect(g.edgeFrom.length).toBe(4)
    expect(g.nodeLng[1] / 1e6).toBeCloseTo(123.01, 6)
  })
  it('rejects a file that is not a road file', () => expect(() => parseRoads(new TextEncoder().encode('<!doctype html><html></html>').buffer as ArrayBuffer)).toThrow())
})

describe('route', () => {
  it('takes the fastest way, with matching array lengths and totals', () => {
    const r = createRouter(graph(N, [...top, ...bottom])).route(N[0], N[2])
    expect(r.durationS).toBeCloseTo(120, 0)
    expect(r.durations).toHaveLength(r.coords.length - 1)
    expect(r.ferry).toHaveLength(r.durations.length)
    expect(r.durations.reduce((a, b) => a + b, 0)).toBeCloseTo(r.durationS, 3)
    expect(r.distanceM).toBeCloseTo(metres(N[0], N[2]), -1)
    expect(r.coords.some((c) => c[1] < 12.995)).toBe(false)
  })
  it('respects one-way roads in both storage directions', () => {
    const g = graph(N, [{ ...top[0], flags: FWD }, { ...top[1], flags: FWD }, ...bottom])
    expect(createRouter(g).route(N[0], N[2]).durationS).toBeCloseTo(120, 0)
    expect(createRouter(g).route(N[2], N[0]).durationS).toBeCloseTo(200, 0)
    const back = graph(N, [{ ...top[0], flags: BACK }, { ...top[1], flags: BACK }, ...bottom])
    expect(createRouter(back).route(N[0], N[2]).durationS).toBeCloseTo(200, 0)
  })
  it('respects banned turns but still allows the opposite turn', () => {
    const g = graph(N, [...top, ...bottom], [[0, 1, 1]])
    expect(createRouter(g).route(N[0], N[2]).durationS).toBeCloseTo(200, 0)
    expect(createRouter(g).route(N[2], N[0]).durationS).toBeCloseTo(120, 0)
  })
  it('keeps edge shape in travel order when driven backwards', () => {
    const g = graph([N[0], N[2]], [{ a: 0, b: 1, s: 100, via: [[123.005, 13.002], [123.015, 13.004]] }])
    const r = createRouter(g).route(N[2], N[0])
    const lngs = r.coords.map((c) => c[0])
    expect([...lngs].sort((a, b) => b - a)).toEqual(lngs)
    expect(r.coords.length).toBeGreaterThanOrEqual(4)
  })
  it('starts and ends part-way along a road', () => {
    const r = createRouter(graph(N, [...top, ...bottom])).route([123.005, 13.0001], [123.015, 13.0001])
    expect(r.durationS).toBeCloseTo(60, 0)
    expect(r.coords[0][0]).toBeCloseTo(123.005, 4)
    expect(r.coords[r.coords.length - 1][0]).toBeCloseTo(123.015, 4)
  })
  it('handles both ends on the same road, either way, and one-way roads', () => {
    const g = graph(N, top)
    expect(createRouter(g).route([123.002, 13], [123.007, 13]).durationS).toBeCloseTo(30, 0)
    expect(createRouter(g).route([123.007, 13], [123.002, 13]).durationS).toBeCloseTo(30, 0)
    const loop = graph(N, [{ ...top[0], flags: FWD }, { ...top[1], flags: FWD }, ...bottom])
    expect(createRouter(loop).route([123.007, 13], [123.002, 13]).durationS).toBeCloseTo(290, -1)
  })
  it('marks ferry segments', () => {
    const r = createRouter(graph(N, [top[0], { a: 1, b: 2, s: 3600, flags: BOTH | FERRY }])).route(N[0], N[2])
    expect(r.ferry.some(Boolean) && r.ferry.some((f) => !f)).toBe(true)
  })
  it('never snaps a start or end onto a ferry line', () => {
    const r = createRouter(graph(N, [top[0], { a: 1, b: 2, s: 3600, flags: BOTH | FERRY }])).route(N[0], [123.013, 13.0])
    expect(r.ferry.every((f) => !f)).toBe(true)
  })
  it('gives clear errors', () => {
    const g = graph([...N, [123.05, 13], [123.06, 13]], [...top, { a: 4, b: 5, s: 60 }])
    expect(code(() => createRouter(g).route(N[0], [123.055, 13]))).toBe('no-route')
    expect(code(() => createRouter(g).route(N[0], [121.0, 14.6]))).toBe('outside-bicol')
    expect(code(() => createRouter(g).route(N[0], N[0]))).toBe('same-place')
  })
  it('gives the same answer when used again', () => {
    const router = createRouter(graph(N, [...top, ...bottom]))
    const first = router.route(N[0], N[2])
    router.route(N[2], N[0])
    expect(router.route(N[0], N[2])).toEqual(first)
  })
  it('crosses a 90,000-junction grid in under a second', () => {
    const size = 300, nodes: LngLat[] = [], edges: E[] = []
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      nodes.push([123 + x * 0.002, 12.5 + y * 0.002])
      const i = y * size + x
      if (x) edges.push({ a: i - 1, b: i, s: 15 + ((x * 7 + y) % 5) })
      if (y) edges.push({ a: i - size, b: i, s: 15 + ((x + y * 3) % 5) })
    }
    const router = createRouter(graph(nodes, edges))
    const t = performance.now()
    const r = router.route(nodes[0], nodes[nodes.length - 1])
    expect(performance.now() - t).toBeLessThan(1000)
    expect(r.durationS).toBeGreaterThan(0)
  })
})
