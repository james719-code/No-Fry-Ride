import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseRoads } from '@/core/roads'
import { createRouter } from '@/core/routing'
import type { LngLat, RideId } from '@/core/types'
import { ROAD_TIME_FACTOR } from '@/core/vehicles'

/** Real travel times in minutes, from riders, travel guides and operators' listings (see data/README.md). */
const KNOWN: readonly [string, string, RideId, number, number][] = [
  ['Naga City', 'Caramoan', 'bus', 240, 300],
  ['Naga City', 'Legazpi City', 'bus', 138, 207],
  ['Naga City', 'San Jose', 'bus', 90, 120],
  ['Legazpi City', 'Tabaco City', 'bus', 30, 45],
  ['Naga City', 'Daet', 'van', 120, 180],
  ['Naga City', 'Caramoan', 'van', 240, 300],
  ['Naga City', 'Legazpi City', 'van', 180, 200],
  ['Legazpi City', 'Donsol', 'van', 90, 90],
  ['Legazpi City', 'Sorsogon City', 'van', 90, 120],
  ['Virac', 'Caramoran', 'van', 180, 180],
  ['Naga City', 'Caramoan', 'jeepney', 300, 300],
  ['Legazpi City', 'Donsol', 'jeepney', 120, 120],
  ['Virac', 'San Andres', 'jeepney', 30, 30],
]

const ROADS = 'public/map/roads.bin'

describe.skipIf(!fs.existsSync(ROADS))('travel times against real trips', () => {
  const router = createRouter(parseRoads(new Uint8Array(fs.readFileSync(ROADS)).buffer))
  const places = JSON.parse(fs.readFileSync('public/map/places.json', 'utf8')) as [string, string, string, number, number][]
  const at = (name: string): LngLat => {
    // Partido's San Jose, not one of the many barangays with that name
    const place = places.find((p) => p[0] === name && /^(town|city)$/.test(p[1]))!
    return [place[3], place[4]]
  }
  const off = KNOWN.map(([from, to, ride, low, high]) => {
    const minutes = (router.route(at(from), at(to)).durationS / 60) * ROAD_TIME_FACTOR[ride]
    const miss = minutes < low ? minutes / low - 1 : minutes > high ? minutes / high - 1 : 0
    return { trip: `${from} to ${to} by ${ride}: ${Math.round(minutes)} min, really ${low}-${high}`, miss }
  })
  if (process.env.SHOW_TIMES) fs.writeFileSync(process.env.SHOW_TIMES, off.map((o) => `${(o.miss * 100).toFixed(0).padStart(4)}%  ${o.trip}`).join('\n'))

  it('is close to most real times, and not too fast or slow overall', () => {
    expect(off.filter((o) => Math.abs(o.miss) > 0.2).length).toBeLessThanOrEqual(3)
    expect(Math.abs(off.reduce((sum, o) => sum + o.miss, 0) / off.length)).toBeLessThan(0.1)
  })
})
