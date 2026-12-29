import { describe, expect, it } from 'vitest'
import { cooler, createWalkRouter, parseWalkTown, shadyAndFast, WALK_MPS } from '@/core/walk'
import { coverageNote, stepText, walkHeadline } from '@/components/walkNotes'
import { townFor, type WalkTownEntry } from '@/workers/walkPlan'
import type { LngLat } from '@/core/types'

const LNG = 123.48
const LAT = 13.69
const M_LAT = 1 / 111195
const M_LNG = M_LAT / Math.cos((LAT * Math.PI) / 180)
const at = (east: number, north: number): LngLat => [LNG + east * M_LNG, LAT + north * M_LAT]

interface Street { from: number; to: number; name: number; left: number; right: number }

/** Packs a town the way data/walk/build.py does. `left` and `right` are skyline steps, 0 open to 15 closed. */
function town(nodes: [number, number][], streets: Street[], names: string[]) {
  const line = streets.map((s) => [nodes[s.from], nodes[s.to]])
  const metres = line.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]))
  const spots = metres.map((m) => Math.max(1, Math.round(m / 10)))
  const running = (counts: number[]) => counts.reduce((sum, n) => [...sum, sum[sum.length - 1] + n], [0])
  const e6 = (points: [number, number][], axis: 0 | 1) => new Int32Array(points.map((p) => Math.round(at(...p)[axis] * 1e6)))
  const skyline = streets.flatMap((s, i) =>
    Array.from({ length: spots[i] }, () => [s.left, s.right].flatMap((v) => Array(12).fill(v | (v << 4)))).flat())
  let head = JSON.stringify({ version: 1, nodes: nodes.length, edges: streets.length, points: line.length * 2, spots: spots.reduce((a, b) => a + b, 0), names })
  while (new TextEncoder().encode(head).length % 4) head += ' '
  const text = new TextEncoder().encode(head)
  const parts = [
    new Uint8Array(new Uint32Array([text.length]).buffer), text,
    ...[e6(nodes, 0), e6(nodes, 1), new Uint32Array(streets.map((s) => s.from)), new Uint32Array(streets.map((s) => s.to)),
      new Uint32Array(running(streets.map(() => 2))), new Uint32Array(running(spots)), new Uint32Array(streets.map((s) => s.name)),
      e6(line.flat(), 0), e6(line.flat(), 1), new Float32Array(metres)].map((a) => new Uint8Array(a.buffer)),
    new Uint8Array(skyline),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) { out.set(p, offset); offset += p.length }
  return createWalkRouter(parseWalkTown(out.buffer))
}

/** Main Street runs straight and open; Shady Lane goes round by the north, 160 m longer, under trees. */
const block = town(
  [[0, 0], [1000, 0], [0, 80], [1000, 80]],
  [
    { from: 0, to: 1, name: 1, left: 0, right: 0 },
    { from: 0, to: 2, name: 0, left: 15, right: 15 },
    { from: 2, to: 3, name: 2, left: 15, right: 15 },
    { from: 3, to: 1, name: 0, left: 15, right: 15 },
  ],
  ['', 'Main Street', 'Shady Lane'],
)
const morning = Date.parse('2026-03-20T09:00:00+08:00')
const night = Date.parse('2026-03-20T21:00:00+08:00')

describe('walking routes', () => {
  it('offers the shady way round next to the fastest way', () => {
    const { fast, shady } = shadyAndFast(block, at(0, 0), at(1000, 0), morning)!
    expect(fast.route.distanceM).toBeCloseTo(1000, -1)
    expect(fast.minutes).toBeCloseTo(1000 / WALK_MPS / 60, 1)
    expect(fast.sunMinutes).toBeCloseTo(fast.minutes, 1)
    expect(shady!.route.distanceM).toBeCloseTo(1160, -1)
    expect(shady!.sunMinutes).toBe(0)
    expect(shady!.steps.map((s) => s.street)).toContain('Shady Lane')
  })

  it('keeps to the fastest way at night, when there is no sun to avoid', () => {
    const { fast, shady } = shadyAndFast(block, at(0, 0), at(1000, 0), night)!
    expect(fast.sunMinutes).toBe(0)
    expect(shady).toBeNull()
  })

  it('does not suggest a very long detour', () => {
    const far = town(
      [[0, 0], [400, 0], [0, 400], [400, 400]],
      [{ from: 0, to: 1, name: 0, left: 0, right: 0 }, { from: 0, to: 2, name: 0, left: 15, right: 15 },
        { from: 2, to: 3, name: 0, left: 15, right: 15 }, { from: 3, to: 1, name: 0, left: 15, right: 15 }],
      [''],
    )
    expect(shadyAndFast(far, at(0, 0), at(400, 0), morning)!.shady).toBeNull()
  })

  it('names the shaded side, and swaps it on the way back', () => {
    const street = town([[0, 0], [500, 0]], [{ from: 0, to: 1, name: 1, left: 15, right: 0 }], ['', 'Rizal Street'])
    const there = street.walk(at(0, 0), at(500, 0), morning, 1)!
    const back = street.walk(at(500, 0), at(0, 0), morning, 1)!
    expect(there.steps).toHaveLength(1)
    expect(there.steps[0].side).toBe('left')
    expect(back.steps[0].side).toBe('right')
    expect(there.sunMinutes + back.sunMinutes).toBe(0)
  })

  it('starts and ends part-way along a street, with matching samples', () => {
    const walk = block.walk(at(203, 5), at(701, -4), morning, 0)!
    expect(walk.route.distanceM).toBeCloseTo(498, -1)
    expect(walk.route.coords[0][0]).toBeCloseTo(at(203, 0)[0], 5)
    expect(walk.route.coords.at(-1)![0]).toBeCloseTo(at(701, 0)[0], 5)
    expect(walk.route.durations).toHaveLength(walk.route.coords.length - 1)
    expect(walk.exposure).toHaveLength(walk.samples.length)
    expect(walk.samples.reduce((s, x) => s + x.durationS, 0)).toBeCloseTo(walk.route.durationS, 3)
    expect(walk.samples[3].heading).toBeCloseTo(90, 0)
  })

  it('gives up on places far from any street', () => {
    expect(block.walk(at(0, 0), at(500, 900), morning, 0)).toBeNull()
  })

  it('suggests a cooler hour only when one helps', () => {
    // Skyline step 8 blocks the sun below 42 degrees
    const street = town([[0, 0], [600, 0]], [{ from: 0, to: 1, name: 0, left: 8, right: 8 }], [''])
    const late = Date.parse('2026-03-20T10:00:00+08:00')
    const now = street.walk(at(0, 0), at(600, 0), late, 1)!
    const better = cooler(street, at(0, 0), at(600, 0), late, now.sunMinutes)!
    expect(now.sunMinutes).toBeGreaterThan(7)
    expect(better.departMs).toBeLessThan(late)
    expect(better.sunMinutes).toBeLessThan(1)
    expect(cooler(block, at(0, 0), at(1000, 0), late, 0)).toBeNull()
  })
})

describe('walking coverage', () => {
  const entry = (id: string, west: number, buildings = 900): WalkTownEntry => ({
    id, name: id, bounds: [west, 13.6, west + 0.1, 13.7], buildings, heights: 0.9, trees: true,
  })
  it('needs both ends in one town with enough mapped buildings', () => {
    const towns = [entry('a', 123.4), entry('b', 123.45), entry('empty', 123.8, 20)]
    expect(townFor(towns, [123.41, 13.65], [123.42, 13.65])?.id).toBe('a')
    expect(townFor(towns, [123.48, 13.65], [123.49, 13.65])?.id).toBe('b')
    expect(townFor(towns, [123.41, 13.65], [123.54, 13.65])).toBeNull()
    expect(townFor(towns, [123.81, 13.65], [123.82, 13.65])).toBeNull()
  })

  it('says what is missing', () => {
    const full = { town: 'Goa', buildings: 5631, heights: 0.9, trees: true }
    expect(coverageNote({ coverage: full })).toMatch(/Goa is estimated from 5,631 mapped buildings and satellite tree heights/)
    expect(coverageNote({ coverage: { ...full, trees: false } })).toMatch(/no tree data/)
    expect(coverageNote({ coverage: { ...full, heights: 0.1 } })).toMatch(/heights are missing/)
    expect(coverageNote({ coverage: null })).toMatch(/both places are in the same town/)
    expect(coverageNote({ coverage: null, shadeFailed: true })).toMatch(/could not be checked/)
  })

  it('never calls a place without data shady', () => {
    const base = { steps: [], minutes: 12, sunMinutes: 0 }
    expect(walkHeadline({ ...base, coverage: null }, false).detail).toMatch(/no shade data/)
    expect(walkHeadline({ ...base, coverage: { town: 'Goa', buildings: 900, heights: 1, trees: true } }, false).headline).toBe('Mostly shady walk.')
    expect(stepText({ street: 'Rizal Street', side: 'left', metres: 10, sunMinutes: 0 })).toBe('Left side of Rizal Street')
  })
})
