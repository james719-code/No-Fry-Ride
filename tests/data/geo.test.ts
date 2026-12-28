import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createRegionIndex,
  distanceMeters,
  lngLatToTile,
  pointInGeometry,
  pointInPolygon,
  polylineLengthMeters,
  tileBounds,
  tilesInBounds,
} from '../../data/lib/geo.mjs'

const provinces = JSON.parse(fs.readFileSync('data/source/provinces.geojson', 'utf8'))

describe('geo primitives', () => {
  it('tests point-in-polygon with holes and MultiPolygon', () => {
    const outer: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ]
    const hole: [number, number][] = [
      [3, 3],
      [7, 3],
      [7, 7],
      [3, 7],
      [3, 3],
    ]
    expect(pointInPolygon(1, 1, [outer, hole])).toBe(true)
    expect(pointInPolygon(5, 5, [outer, hole])).toBe(false)
    expect(pointInPolygon(11, 5, [outer, hole])).toBe(false)

    const multi = {
      type: 'MultiPolygon',
      coordinates: [
        [outer, hole],
        [
          [
            [20, 20],
            [25, 20],
            [25, 25],
            [20, 25],
            [20, 20],
          ],
        ],
      ],
    }
    expect(pointInGeometry(1, 1, multi)).toBe(true)
    expect(pointInGeometry(5, 5, multi)).toBe(false)
    expect(pointInGeometry(22, 22, multi)).toBe(true)
    expect(pointInGeometry(15, 15, multi)).toBe(false)
  })

  it('computes accurate distances in metres', () => {
    // 1 degree latitude is ~111,195 m
    expect(distanceMeters([123, 13], [123, 14])).toBeCloseTo(111195, -2)
    // Naga City to Legazpi City straight-line ~80 km
    const nagaToLegazpi = distanceMeters([123.18139, 13.61917], [123.74073, 13.14125])
    expect(nagaToLegazpi).toBeGreaterThan(78_000)
    expect(nagaToLegazpi).toBeLessThan(83_000)

    expect(
      polylineLengthMeters([
        [123, 13],
        [123, 13.5],
        [123, 14],
      ]),
    ).toBeCloseTo(distanceMeters([123, 13], [123, 14]), 1)
  })

  it('computes consistent Web Mercator tile bounds and tile indices', () => {
    const world = tileBounds(0, 0, 0)
    expect(world.west).toBeCloseTo(-180, 6)
    expect(world.east).toBeCloseTo(180, 6)
    expect(world.north).toBeGreaterThan(85)
    expect(world.south).toBeLessThan(-85)

    const t = lngLatToTile(123.18139, 13.61917, 10)
    const b = tileBounds(10, t.x, t.y)
    expect(123.18139).toBeGreaterThanOrEqual(b.west)
    expect(123.18139).toBeLessThanOrEqual(b.east)
    expect(13.61917).toBeGreaterThanOrEqual(b.south)
    expect(13.61917).toBeLessThanOrEqual(b.north)
  })
})

describe('createRegionIndex on Bicol provinces', () => {
  const index = createRegionIndex(provinces)

  it('identifies all 6 Bicol provincial capitals accurately', () => {
    expect(index.findProvince(123.74073, 13.14125)).toBe('Albay')
    expect(index.findProvince(122.9553, 14.1122)).toBe('Camarines Norte')
    expect(index.findProvince(123.18139, 13.61917)).toBe('Camarines Sur')
    expect(index.findProvince(124.2374, 13.5848)).toBe('Catanduanes')
    expect(index.findProvince(123.62494, 12.37169)).toBe('Masbate')
    expect(index.findProvince(123.99333, 12.97389)).toBe('Sorsogon')
    expect(index.findProvince(120.9842, 14.5995)).toBeNull()
  })

  it('checks point and tile proximity within N km', () => {
    // Inside Bicol
    expect(index.isPointWithinKm(123.18139, 13.61917, 0)).toBe(true)
    // Open sea far from Bicol (Manila Bay)
    expect(index.isPointWithinKm(120.9842, 14.5995, 5)).toBe(false)
    // Offshore just east of Legazpi (~2.5 km in Albay Gulf)
    expect(index.containsPoint(123.78, 13.14)).toBe(false)
    expect(index.isPointWithinKm(123.78, 13.14, 5)).toBe(true)
    expect(index.isPointWithinKm(123.78, 13.14, 1)).toBe(false)

    // Tile containing Naga City
    const nagaTile = lngLatToTile(123.18139, 13.61917, 13)
    expect(index.isTileWithinKm(13, nagaTile.x, nagaTile.y, 5)).toBe(true)

    // Tile containing Manila
    const manilaTile = lngLatToTile(120.9842, 14.5995, 13)
    expect(index.isTileWithinKm(13, manilaTile.x, manilaTile.y, 5)).toBe(false)
  })

  it('handles 60,000 isTileWithinKm calls quickly', () => {
    const tiles = tilesInBounds({ west: 122.0, south: 11.5, east: 124.7, north: 14.7 }, 15).slice(0, 60_000)
    expect(tiles.length).toBe(60_000)

    const t0 = performance.now()
    let insideCount = 0
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i]
      if (index.isTileWithinKm(t.z, t.x, t.y, 5)) insideCount++
    }
    const elapsedMs = performance.now() - t0

    expect(insideCount).toBeGreaterThan(10_000)
    expect(insideCount).toBeLessThan(50_000)
    expect(elapsedMs).toBeLessThan(3000)
  })
})
