import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import {
  checkMapDataAvailability,
  createBundleTileLoader,
  parseBundle,
  parseTileUrl,
  tileToBundleName,
} from '@/map/bundleProtocol'

function makeBundleBuffer(tiles: Record<string, Uint8Array>): ArrayBuffer {
  const index: Record<string, [number, number]> = {}
  const chunks: Uint8Array[] = []
  let offset = 0

  for (const [key, bytes] of Object.entries(tiles)) {
    index[key] = [offset, bytes.byteLength]
    chunks.push(bytes)
    offset += bytes.byteLength
  }

  const headerBytes = new TextEncoder().encode(JSON.stringify(index))
  const totalLen = 4 + headerBytes.byteLength + offset
  const out = new Uint8Array(totalLen)
  const view = new DataView(out.buffer)
  view.setUint32(0, headerBytes.byteLength, true)
  out.set(headerBytes, 4)

  let cursor = 4 + headerBytes.byteLength
  for (const chunk of chunks) {
    out.set(chunk, cursor)
    cursor += chunk.byteLength
  }

  return out.buffer
}

describe('tileToBundleName', () => {
  it('maps z0 through z9 to the base bundle', () => {
    expect(tileToBundleName(0, 0, 0)).toBe('base')
    expect(tileToBundleName(5, 26, 14)).toBe('base')
    expect(tileToBundleName(9, 430, 236)).toBe('base')
  })

  it('maps z10 through z12 to their parent z10 tile bundle', () => {
    expect(tileToBundleName(10, 861, 472)).toBe('10-861-472')
    expect(tileToBundleName(11, 1722, 944)).toBe('10-861-472')
    expect(tileToBundleName(11, 1723, 945)).toBe('10-861-472')
    expect(tileToBundleName(12, 3447, 1891)).toBe('10-861-472')
  })

  it('maps z13 through z15 to their parent z13 tile bundle', () => {
    expect(tileToBundleName(13, 6888, 3776)).toBe('13-6888-3776')
    expect(tileToBundleName(14, 13777, 7553)).toBe('13-6888-3776')
    expect(tileToBundleName(15, 27555, 15107)).toBe('13-6888-3776')
  })

  it('returns null for out-of-range coordinates or zooms', () => {
    expect(tileToBundleName(-1, 0, 0)).toBeNull()
    expect(tileToBundleName(16, 0, 0)).toBeNull()
    expect(tileToBundleName(0, 1, 0)).toBeNull()
    expect(tileToBundleName(10, -1, 0)).toBeNull()
    expect(tileToBundleName(10, 1024, 0)).toBeNull()
    expect(tileToBundleName(10.5, 0, 0)).toBeNull()
  })
})

describe('parseTileUrl', () => {
  it('parses bicol:// tile URLs', () => {
    expect(parseTileUrl('bicol://10/861/472')).toEqual({ z: 10, x: 861, y: 472 })
    expect(parseTileUrl('bicol://tiles/13/6888/3776.pbf')).toEqual({
      z: 13,
      x: 6888,
      y: 3776,
    })
    expect(parseTileUrl('https://example.com/10/1/2')).toBeNull()
  })
})

describe('parseBundle & createBundleTileLoader', () => {
  it('unzips gzip-compressed tiles from a bundle and shares in-flight fetches', async () => {
    const rawTileA = new Uint8Array([1, 2, 3, 4, 5])
    const rawTileB = new Uint8Array([9, 8, 7, 6])
    const bundleBuf = makeBundleBuffer({
      '10/861/472': new Uint8Array(gzipSync(rawTileA)),
      '11/1722/944': new Uint8Array(gzipSync(rawTileB)),
    })

    expect(parseBundle(bundleBuf)).not.toBeNull()

    const fetchFn = vi.fn(async () => {
      return new Response(bundleBuf.slice(0), {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      })
    })

    const loader = createBundleTileLoader({
      bundles: new Set(['10-861-472']),
      fetchFn: fetchFn as unknown as typeof fetch,
    })

    // Two concurrent requests in the same bundle should share a single fetch
    const [tileA, tileB] = await Promise.all([
      loader.loadTile(10, 861, 472),
      loader.loadTile(11, 1722, 944),
    ])

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(new Uint8Array(tileA)).toEqual(rawTileA)
    expect(new Uint8Array(tileB)).toEqual(rawTileB)

    // Missing tile inside existing bundle returns empty tile without refetching
    const missing = await loader.loadTile(11, 1723, 945)
    expect(missing.byteLength).toBe(0)
    expect(fetchFn).toHaveBeenCalledTimes(1)

    // Tile in bundle not listed in manifest returns empty tile without fetching
    const unlisted = await loader.loadTile(10, 100, 100)
    expect(unlisted.byteLength).toBe(0)
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('evicts oldest cached bundles once maxCacheSize is reached', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const match = /10-(\d+)-(\d+)\.bin/.exec(url)
      const x = match ? Number(match[1]) : 0
      const y = match ? Number(match[2]) : 0
      const buf = makeBundleBuffer({
        [`10/${x}/${y}`]: new Uint8Array(gzipSync(new Uint8Array([x & 0xff]))),
      })
      return new Response(buf, {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      })
    })

    const loader = createBundleTileLoader({
      maxCacheSize: 2,
      fetchFn: fetchFn as unknown as typeof fetch,
    })

    await loader.loadTile(10, 1, 1) // cache: [1]
    await loader.loadTile(10, 2, 1) // cache: [1, 2]
    await loader.loadTile(10, 1, 1) // touch 1 -> cache: [2, 1]
    await loader.loadTile(10, 3, 1) // evicts 2 -> cache: [1, 3]

    expect(loader.cacheSize).toBe(2)
    expect(fetchFn).toHaveBeenCalledTimes(3)

    // 1 is still cached -> no new fetch
    await loader.loadTile(10, 1, 1)
    expect(fetchFn).toHaveBeenCalledTimes(3)

    // 2 was evicted -> triggers a refetch
    await loader.loadTile(10, 2, 1)
    expect(fetchFn).toHaveBeenCalledTimes(4)
  })

  it('returns an empty tile when the server responds with HTML SPA fallback', async () => {
    const fetchFn = vi.fn(async () => {
      return new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    })

    const loader = createBundleTileLoader({
      fetchFn: fetchFn as unknown as typeof fetch,
    })

    const tile = await loader.loadTile(5, 26, 14)
    expect(tile.byteLength).toBe(0)
  })
})

describe('checkMapDataAvailability', () => {
  it('treats HTML fallback responses as missing data', async () => {
    const fetchFn = vi.fn(async () => {
      return new Response('<html>not found</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    })

    const result = await checkMapDataAvailability('', fetchFn as unknown as typeof fetch)
    expect(result.hasVectorTiles).toBe(false)
    expect(result.hasTerrain).toBe(false)
    expect(result.bundles).toBeNull()
  })

  it('recognizes valid tiles.json and PNG terrain tiles', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/map/tiles.json')) {
        return new Response(
          JSON.stringify({ version: 1, minzoom: 0, maxzoom: 15, bundles: ['base', '10-861-472'] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(null, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    })

    const result = await checkMapDataAvailability('', fetchFn as unknown as typeof fetch)
    expect(result.hasVectorTiles).toBe(true)
    expect(result.hasTerrain).toBe(true)
    expect(result.bundles).toEqual(new Set(['base', '10-861-472']))
  })
})
