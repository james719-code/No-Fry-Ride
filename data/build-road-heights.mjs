import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDem } from './lib/dem.mjs'
import { parseRoads } from './lib/roads.mjs'

const STEP = 1 / 3600

/**
 * Write `public/map/road-heights.bin`: the ground height at every road shape point, in the order
 * of `roads.bin`. A uint32 count, then one uint16 per point in tenths of a metre.
 * Run it again whenever `roads.bin` is rebuilt.
 */
export function buildRoadHeights(options = {}) {
  const roadsPath = options.roadsPath ?? path.resolve('public/map/roads.bin')
  const demDir = options.demDir ?? path.resolve('data/raw/copernicus-dem-30m')
  const outPath = options.outPath ?? path.resolve('public/map/road-heights.bin')

  const file = fs.readFileSync(roadsPath)
  const roads = parseRoads(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
  const dem = openDem(demDir)
  const count = roads.pointLng.length
  const out = Buffer.alloc(4 + count * 2)
  out.writeUInt32LE(count, 0)

  const around = new Float64Array(9)
  for (let p = 0; p < count; p++) {
    const lng = roads.pointLng[p] / 1e6
    const lat = roads.pointLat[p] / 1e6
    // The heights include trees and roofs; the middle of nine neighbours ignores single tall ones
    for (let i = 0; i < 9; i++) {
      around[i] = dem.sample(lng + ((i % 3) - 1) * STEP, lat + (Math.floor(i / 3) - 1) * STEP)
    }
    around.sort()
    out.writeUInt16LE(Math.max(0, Math.min(65535, Math.round(around[4] * 10))), 4 + p * 2)
  }

  fs.writeFileSync(outPath, out)
  console.log(`Road heights built: ${count} points, ${(out.length / 1024 / 1024).toFixed(2)} MB`)
  return { count, byteLength: out.length }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) buildRoadHeights()
