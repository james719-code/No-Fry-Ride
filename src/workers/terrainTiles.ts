import { asset } from '../lib/asset'
import { TERRAIN_ZOOM } from '../core/mountains'

/** The tiles data/build-terrain.mjs writes. Beyond them there is only sea, or land too far to matter. */
const COVERAGE = { west: 859, east: 866, north: 469, south: 478 }
const TIMEOUT_MS = 8000

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

/**
 * Heights in metres from an 8-bit RGB Terrarium PNG. Decoded by hand because browsers may
 * colour-correct or add privacy noise to canvas pixels, which would move mountains.
 */
export async function decodeTerrainPng(buffer: ArrayBuffer): Promise<Float32Array> {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG')
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (bytes[24] !== 8 || bytes[25] !== 2 || bytes[28] !== 0) throw new Error('Unexpected PNG format')

  const parts: BlobPart[] = []
  for (let pos = 8; pos + 12 <= bytes.length; ) {
    const length = view.getUint32(pos)
    if (view.getUint32(pos + 4) === 0x49444154) parts.push(bytes.slice(pos + 8, pos + 8 + length))
    pos += length + 12
  }
  const inflated = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))
  const raw = new Uint8Array(await new Response(inflated).arrayBuffer())

  const stride = width * 3
  if (raw.length !== (stride + 1) * height) throw new Error('Damaged PNG')
  const rgb = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const from = y * (stride + 1) + 1
    const row = y * stride
    for (let x = 0; x < stride; x++) {
      const left = x >= 3 ? rgb[row + x - 3] : 0
      const up = y > 0 ? rgb[row - stride + x] : 0
      const upLeft = x >= 3 && y > 0 ? rgb[row - stride + x - 3] : 0
      const guess =
        filter === 1 ? left
        : filter === 2 ? up
        : filter === 3 ? (left + up) >> 1
        : filter === 4 ? paeth(left, up, upLeft)
        : 0
      rgb[row + x] = raw[from + x] + guess
    }
  }

  const heights = new Float32Array(width * height)
  for (let i = 0; i < heights.length; i++) {
    heights[i] = rgb[i * 3] * 256 + rgb[i * 3 + 1] + rgb[i * 3 + 2] / 256 - 32768
  }
  return heights
}

const loaded = new Map<string, Promise<Float32Array>>()

async function fetchTile(key: string): Promise<Float32Array> {
  const response = await fetch(asset(`/map/terrain/${TERRAIN_ZOOM}/${key}.png`), {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Terrain tile ${key} is missing`)
  return decodeTerrainPng(await response.arrayBuffer())
}

/** Loads the tiles inside our coverage, keeping them for the next trip. Rejects if any fails. */
export async function loadTerrain(keys: readonly string[]): Promise<Map<string, Float32Array>> {
  const inside = keys.filter((key) => {
    const [x, y] = key.split('/').map(Number)
    return x >= COVERAGE.west && x <= COVERAGE.east && y >= COVERAGE.north && y <= COVERAGE.south
  })
  const entries = await Promise.all(
    inside.map(async (key): Promise<[string, Float32Array]> => {
      let tile = loaded.get(key)
      if (!tile) {
        tile = fetchTile(key)
        loaded.set(key, tile)
        tile.catch(() => loaded.delete(key))
      }
      return [key, await tile]
    }),
  )
  return new Map(entries)
}
