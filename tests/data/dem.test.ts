import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BICOL_DEM, createDemTileSampler, decodeDem, openDem } from '../../data/lib/dem.mjs'

const DIR = 'data/raw/copernicus-dem-30m'

describe('Copernicus heights', () => {
  it('refuses files that are not the expected TIFF', () => {
    expect(() => decodeDem(new Uint8Array(64))).toThrow(/TIFF/)
  })

  it.runIf(fs.existsSync(DIR))('puts Mayon, Naga and the sea where they belong', () => {
    const dem = openDem(DIR)
    expect(dem.sample(123.6858, 13.2558)).toBeGreaterThan(2400)
    expect(dem.sample(123.6858, 13.2558)).toBeLessThan(2470)
    expect(dem.sample(123.1814, 13.6218)).toBeLessThan(20)
    expect(Math.abs(dem.sample(123.9, 13.35))).toBeLessThan(3)
    // Both sides of a join between two files
    expect(Math.abs(dem.sample(123.5, 13.0001) - dem.sample(123.5, 12.9999))).toBeLessThan(15)
  })

  it.runIf(fs.existsSync(DIR))('fades into the other source at the edge of the download', () => {
    const tiles = createDemTileSampler(DIR, { sample: () => 500 })
    expect(tiles.sample(BICOL_DEM.west - 0.1, 13)).toBe(500)
    expect(tiles.sample(BICOL_DEM.west + 0.0001, 14.5)).toBeGreaterThan(490)
    expect(tiles.sample(123.6858, 13.2558)).toBeGreaterThan(2350)
  }, 20000)
})
