import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { buildTiles } from '../../data/build-tiles.mjs'
import { bundleNameForTile, packBundle, readBundle } from '../../data/lib/bundle.mjs'
import { createRegionIndex } from '../../data/lib/geo.mjs'
import { enumerateBicolTiles, sortBundleNames } from '../../data/lib/tiles.mjs'

describe('bundle packing and reading', () => {
  it('maps tile coordinates to the expected bundle names', () => {
    expect(bundleNameForTile(0, 0, 0)).toBe('base')
    expect(bundleNameForTile(9, 430, 236)).toBe('base')
    expect(bundleNameForTile(10, 861, 472)).toBe('10-861-472')
    expect(bundleNameForTile(11, 1723, 945)).toBe('10-861-472')
    expect(bundleNameForTile(12, 3447, 1891)).toBe('10-861-472')
    expect(bundleNameForTile(13, 6888, 3776)).toBe('13-6888-3776')
    expect(bundleNameForTile(14, 13777, 7553)).toBe('13-6888-3776')
    expect(bundleNameForTile(15, 27555, 15107)).toBe('13-6888-3776')
  })

  it('round-trips gzipped tiles through packBundle and readBundle with exact binary format', () => {
    const t1 = new Uint8Array(gzipSync(Buffer.from('tile-payload-alpha')))
    const t2 = new Uint8Array(gzipSync(Buffer.from('tile-payload-beta-longer-content')))
    const t3 = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xaa, 0xbb])

    const packed = packBundle([
      ['10/861/472', t1],
      ['11/1722/944', t2],
      ['12/3444/1888', t3],
    ])

    // Verify wire layout: uint32 LE header len, JSON header, raw bytes
    const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
    const headerLen = view.getUint32(0, true)
    const header = JSON.parse(new TextDecoder().decode(packed.subarray(4, 4 + headerLen)))
    expect(Object.keys(header)).toEqual(['10/861/472', '11/1722/944', '12/3444/1888'])
    expect(header['10/861/472']).toEqual([0, t1.byteLength])
    expect(header['11/1722/944']).toEqual([t1.byteLength, t2.byteLength])
    expect(4 + headerLen + t1.byteLength + t2.byteLength + t3.byteLength).toBe(packed.byteLength)

    const unpacked = readBundle(packed)
    expect(unpacked.size).toBe(3)
    expect(Buffer.from(unpacked.get('10/861/472')!).equals(Buffer.from(t1))).toBe(true)
    expect(gunzipSync(unpacked.get('11/1722/944')!).toString('utf8')).toBe('tile-payload-beta-longer-content')
    expect([...unpacked.get('12/3444/1888')!]).toEqual([0x1f, 0x8b, 0x08, 0x00, 0xaa, 0xbb])

    // Also works when passed an ArrayBuffer directly
    const fromArrayBuffer = readBundle(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength))
    expect(fromArrayBuffer.size).toBe(3)
  })

  it('rejects malformed bundle buffers', () => {
    expect(() => readBundle(new Uint8Array([1, 2]))).toThrow()
    expect(() => readBundle(new Uint8Array([99, 0, 0, 0, 123, 125]))).toThrow()
  })

  it('enumerates Bicol tiles and builds cached bundles + tiles.json without network', async () => {
    const provinces = JSON.parse(fs.readFileSync('data/source/provinces.geojson', 'utf8'))
    const regionIndex = createRegionIndex(provinces)
    const { tiles, byBundle } = enumerateBicolTiles(regionIndex, { minZoom: 0, maxZoom: 10 })
    expect(tiles.length).toBeGreaterThan(50)
    expect(byBundle.has('base')).toBe(true)
    expect(sortBundleNames([...byBundle.keys()])[0]).toBe('base')

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nfr-tiles-test-'))
    try {
      let fetchCalls = 0
      const fakeFetch = async (z: number, x: number, y: number) => {
        fetchCalls++
        // Leave some tiles empty to test omission
        if ((x + y) % 5 === 0 && z === 10) return null
        return new Uint8Array(gzipSync(Buffer.from(`mvt:${z}/${x}/${y}`)))
      }

      const opts = {
        pmtilesUrl: 'https://example.invalid/test.pmtiles',
        fetchTile: fakeFetch,
        cacheBaseDir: path.join(tmpDir, 'raw'),
        outTilesDir: path.join(tmpDir, 'out', 'tiles'),
        manifestPath: path.join(tmpDir, 'out', 'tiles.json'),
        minZoom: 8,
        maxZoom: 10,
        concurrency: 4,
      }

      const run1 = await buildTiles(opts)
      expect(fetchCalls).toBeGreaterThan(0)
      expect(run1.bundleCount).toBeGreaterThan(1)
      expect(run1.manifest.version).toBe(1)
      expect(run1.manifest.bundles[0]).toBe('base')

      const baseBin = fs.readFileSync(path.join(opts.outTilesDir, 'base.bin'))
      const baseMap = readBundle(baseBin)
      expect(baseMap.size).toBeGreaterThan(10)
      const firstKey = [...baseMap.keys()][0]
      expect(gunzipSync(baseMap.get(firstKey)!).toString('utf8')).toBe(`mvt:${firstKey}`)

      // Second run must resume entirely from cache with 0 network calls
      const callsBefore = fetchCalls
      const run2 = await buildTiles(opts)
      expect(fetchCalls).toBe(callsBefore)
      expect(run2.bundleCount).toBe(run1.bundleCount)
      expect(run2.tileCount).toBe(run1.tileCount)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
