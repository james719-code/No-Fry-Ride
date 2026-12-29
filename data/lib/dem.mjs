import fs from 'node:fs'
import path from 'node:path'
import { inflateSync } from 'node:zlib'

/** Heights per degree in a Copernicus GLO-30 file near the equator, so about 30 m apart. */
const SIDE = 3600
const TILE = 1024

/** The 12 one-degree squares that cover the Bicol Region. */
export const BICOL_DEM = { west: 122, east: 125, south: 11, north: 15 }

export const demFileName = (lat, lng) =>
  `Copernicus_DSM_COG_10_N${lat}_00_E${lng}_00_DEM`

/**
 * Decode the full-size picture of a Copernicus GLO-30 GeoTIFF: 32-bit float heights in
 * deflated 1024 px tiles with the floating-point predictor. Row 0 is the northern edge.
 *
 * @param {Uint8Array} bytes
 * @returns {Float32Array} 3600 x 3600 heights in metres
 */
export function decodeDem(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== 0x002a4949) throw new Error('Not a little-endian TIFF')
  const dir = view.getUint32(4, true)
  const tags = new Map()
  for (let i = 0; i < view.getUint16(dir, true); i++) {
    const at = dir + 2 + i * 12
    const type = view.getUint16(at + 2, true)
    const count = view.getUint32(at + 4, true)
    tags.set(view.getUint16(at, true), {
      count,
      value: type === 3 && count === 1 ? view.getUint16(at + 8, true) : view.getUint32(at + 8, true),
    })
  }
  const expected = { 256: SIDE, 257: SIDE, 258: 32, 259: 8, 317: 3, 322: TILE, 323: TILE, 339: 3 }
  for (const [tag, value] of Object.entries(expected)) {
    if (tags.get(Number(tag))?.value !== value) throw new Error(`Unexpected TIFF layout (tag ${tag})`)
  }

  const heights = new Float32Array(SIDE * SIDE)
  const across = Math.ceil(SIDE / TILE)
  const offsets = tags.get(324)
  const sizes = tags.get(325)
  const rowBytes = TILE * 4
  const word = new DataView(new ArrayBuffer(4))
  for (let t = 0; t < offsets.count; t++) {
    const start = view.getUint32(offsets.value + t * 4, true)
    const size = view.getUint32(sizes.value + t * 4, true)
    if (start + size > bytes.length) throw new Error('The TIFF is cut short')
    const raw = inflateSync(bytes.subarray(start, start + size))
    const left = (t % across) * TILE
    const top = Math.floor(t / across) * TILE
    for (let y = 0; y < TILE && top + y < SIDE; y++) {
      const row = y * rowBytes
      for (let i = 1; i < rowBytes; i++) raw[row + i] = (raw[row + i] + raw[row + i - 1]) & 0xff
      // The four bytes of each number are stored apart, most significant first
      for (let x = 0; x < TILE && left + x < SIDE; x++) {
        for (let b = 0; b < 4; b++) word.setUint8(b, raw[row + b * TILE + x])
        heights[(top + y) * SIDE + left + x] = word.getFloat32(0, false)
      }
    }
  }
  return heights
}

/**
 * Read heights anywhere in the downloaded squares. Files load when first needed.
 *
 * @param {string} dir folder with the `.tif` files
 */
export function openDem(dir) {
  const loaded = new Map()
  const square = (lat, lng) => {
    const key = `${lat}/${lng}`
    if (!loaded.has(key)) {
      loaded.set(key, decodeDem(fs.readFileSync(path.join(dir, `${demFileName(lat, lng)}.tif`))))
    }
    return loaded.get(key)
  }
  /** One stored height, by whole steps east of 122 E and south of 15 N. */
  const at = (col, row) => {
    const c = Math.max(0, Math.min((BICOL_DEM.east - BICOL_DEM.west) * SIDE - 1, col))
    // Each file starts on its northern edge, so its southern edge belongs to the next one
    const r = Math.max(0, Math.min((BICOL_DEM.north - BICOL_DEM.south) * SIDE - 1, row))
    const heights = square(BICOL_DEM.north - 1 - Math.floor(r / SIDE), BICOL_DEM.west + Math.floor(c / SIDE))
    return heights[(r % SIDE) * SIDE + (c % SIDE)]
  }
  return {
    covers: (lng, lat) =>
      lng >= BICOL_DEM.west && lng < BICOL_DEM.east && lat > BICOL_DEM.south && lat <= BICOL_DEM.north,
    nearest: (lng, lat) =>
      at(Math.round((lng - BICOL_DEM.west) * SIDE), Math.round((BICOL_DEM.north - lat) * SIDE)),
    sample(lng, lat) {
      const x = (lng - BICOL_DEM.west) * SIDE
      const y = (BICOL_DEM.north - lat) * SIDE
      const c = Math.floor(x)
      const r = Math.floor(y)
      const fx = x - c
      const fy = y - r
      return (
        (at(c, r) * (1 - fx) + at(c + 1, r) * fx) * (1 - fy) +
        (at(c, r + 1) * (1 - fx) + at(c + 1, r + 1) * fx) * fy
      )
    },
  }
}

const BLOCK = 5
/** Width of the strip along the downloaded edge where the two sources are blended, in degrees. */
const BLEND = 0.05

/**
 * Heights for the map tiles: the Copernicus squares averaged to about 150 m (one pixel at zoom 10),
 * fading into `outside` at the edge of the downloaded area.
 *
 * @param {string} dir
 * @param {{ sample: (lng: number, lat: number) => number }} outside
 */
export function createDemTileSampler(dir, outside) {
  const { west, east, south, north } = BICOL_DEM
  const side = SIDE / BLOCK
  const width = (east - west) * side
  const height = (north - south) * side
  const grid = new Float32Array(width * height)
  for (let lat = south; lat < north; lat++) {
    for (let lng = west; lng < east; lng++) {
      const heights = decodeDem(fs.readFileSync(path.join(dir, `${demFileName(lat, lng)}.tif`)))
      const left = (lng - west) * side
      const top = (north - 1 - lat) * side
      for (let i = 0; i < heights.length; i++) {
        const row = top + Math.floor(Math.floor(i / SIDE) / BLOCK)
        grid[row * width + left + Math.floor((i % SIDE) / BLOCK)] += heights[i] / (BLOCK * BLOCK)
      }
    }
  }

  const inside = (lng, lat) => {
    // The middle of a block of five is two steps in from its first height
    const x = Math.max(0, Math.min(width - 1.001, (lng - west) * side - 0.4))
    const y = Math.max(0, Math.min(height - 1.001, (north - lat) * side - 0.4))
    const c = Math.floor(x)
    const r = Math.floor(y)
    const fx = x - c
    const i = r * width + c
    const upper = grid[i] * (1 - fx) + grid[i + 1] * fx
    const lower = grid[i + width] * (1 - fx) + grid[i + width + 1] * fx
    return upper + (lower - upper) * (y - r)
  }

  return {
    sample(lng, lat) {
      const edge = Math.min(lng - west, east - lng, lat - south, north - lat)
      if (edge <= 0) return outside.sample(lng, lat)
      const share = Math.min(1, edge / BLEND)
      const h = inside(lng, lat) * share + (share < 1 ? outside.sample(lng, lat) * (1 - share) : 0)
      // Quarter metres are plenty here, and they keep the picture files small
      return Math.max(0, Math.round(h * 4) / 4)
    },
  }
}
