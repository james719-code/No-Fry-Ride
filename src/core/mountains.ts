import { sunPosition } from './sun'
import type { Sample } from './types'

/** The most detailed terrain we ship: 256 px tiles, about 150 m per pixel in Bicol. */
export const TERRAIN_ZOOM = 10
const TILE_PX = 256
const WORLD_PX = TILE_PX * 2 ** TERRAIN_ZOOM

const DEG2RAD = Math.PI / 180
const METRES_PER_DEGREE = 111320
/** Twice the Earth's radius, stretched because air bends light slightly around the curve. */
const CURVE_M = (2 * 6371000) / (1 - 0.13)

/** Height points are about 650 m apart, so anything nearer than this is guesswork, not a mountain. */
const NEAREST_M = 1000
const FURTHEST_M = 60_000
/** Just above Mayon, the highest point in the region. */
const HIGHEST_M = 2500
const EYE_M = 2
/** The sun is about half a degree wide, so it slips behind a ridge gradually. */
const SUN_WIDTH_DEG = 0.53

/** Ground height in metres; 0 at sea. */
export type HeightAt = (lng: number, lat: number) => number

function toPixel(lng: number, lat: number): [number, number] {
  const phi = lat * DEG2RAD
  return [
    ((lng + 180) / 360) * WORLD_PX,
    ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * WORLD_PX,
  ]
}

function along(sample: Sample, azimuth: number, distance: number): [number, number] {
  const az = azimuth * DEG2RAD
  return [
    sample.lng + (Math.sin(az) * distance) / (METRES_PER_DEGREE * Math.cos(sample.lat * DEG2RAD)),
    sample.lat + (Math.cos(az) * distance) / METRES_PER_DEGREE,
  ]
}

/** How far away the tallest mountain could still reach a sun this high; 0 when none could. */
function reach(elevation: number): number {
  if (elevation <= 0) return 0
  const metres = Math.min(FURTHEST_M, HIGHEST_M / Math.tan(elevation * DEG2RAD))
  return metres > NEAREST_M ? metres : 0
}

/** The "x/y" terrain tiles needed to look toward the sun from every sample. */
export function mountainTiles(samples: readonly Sample[]): string[] {
  const keys = new Set<string>()
  for (const sample of samples) {
    if (sample.ferry) continue
    const sun = sunPosition(sample.timeMs, sample.lng, sample.lat)
    const end = reach(sun.elevation)
    if (end === 0) continue
    for (let d = 0; ; d = Math.min(end, d + 2000)) {
      const [px, py] = toPixel(...along(sample, sun.azimuth, d))
      // Heights blend neighbouring pixels, so a point by an edge needs the next tile too
      for (const ox of [-1, 1]) {
        for (const oy of [-1, 1]) {
          keys.add(`${Math.floor((px + ox) / TILE_PX)}/${Math.floor((py + oy) / TILE_PX)}`)
        }
      }
      if (d >= end) break
    }
  }
  return [...keys]
}

/** Reads smooth heights out of loaded tiles. Tiles we do not have are open sea. */
export function createHeightReader(tiles: ReadonlyMap<string, Float32Array>): HeightAt {
  const pixel = (x: number, y: number): number => {
    const tile = tiles.get(`${Math.floor(x / TILE_PX)}/${Math.floor(y / TILE_PX)}`)
    return tile ? tile[(y % TILE_PX) * TILE_PX + (x % TILE_PX)] : 0
  }
  return (lng, lat) => {
    const [px, py] = toPixel(lng, lat)
    const x = Math.floor(px - 0.5)
    const y = Math.floor(py - 0.5)
    const fx = px - 0.5 - x
    const fy = py - 0.5 - y
    const top = pixel(x, y) * (1 - fx) + pixel(x + 1, y) * fx
    const bottom = pixel(x, y + 1) * (1 - fx) + pixel(x + 1, y + 1) * fx
    return top * (1 - fy) + bottom * fy
  }
}

/** Share of the sun that clears the mountains at each sample: 1 is open sky, 0 is fully hidden. */
export function openSkyAlong(samples: readonly Sample[], heightAt: HeightAt): number[] {
  return samples.map((sample) => {
    if (sample.ferry) return 1
    const sun = sunPosition(sample.timeMs, sample.lng, sample.lat)
    const end = reach(sun.elevation)
    if (end === 0) return 1

    const eye = heightAt(sample.lng, sample.lat) + EYE_M
    let steepest = 0
    for (let d = NEAREST_M; d <= end; d += Math.max(150, d * 0.02)) {
      const rise = heightAt(...along(sample, sun.azimuth, d)) - eye - (d * d) / CURVE_M
      if (rise > steepest * d) steepest = rise / d
    }
    if (steepest === 0) return 1
    const skyline = Math.atan(steepest) / DEG2RAD
    return Math.max(0, Math.min(1, (sun.elevation - skyline) / SUN_WIDTH_DEG + 0.5))
  })
}

/** Road minutes in which a mountain hides at least half of the sun. */
export function mountainMinutes(samples: readonly Sample[]): number {
  return samples.reduce(
    (sum, s) => ((s.openSky ?? 1) < 0.5 && !s.ferry ? sum + s.durationS / 60 : sum),
    0,
  )
}
