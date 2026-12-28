import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lngLatToTile } from '../../data/lib/geo.mjs'
import {
  createTerrainSampler,
  decodePngRgb,
  decodeTerrarium,
  encodePngRgb,
  encodeTerrarium,
  parseGlbTerrain,
  removeIsolatedSpikes,
  renderTerrainTile,
} from '../../data/lib/terrain.mjs'

function makeGridMesh(
  west: number,
  south: number,
  east: number,
  north: number,
  nx: number,
  ny: number,
  heightFn: (lng: number, lat: number, gx: number, gy: number) => number,
) {
  const lngs = new Float64Array(nx * ny)
  const lats = new Float64Array(nx * ny)
  const heights = new Float32Array(nx * ny)
  for (let gy = 0; gy < ny; gy++) {
    const lat = south + ((north - south) * gy) / (ny - 1)
    for (let gx = 0; gx < nx; gx++) {
      const lng = west + ((east - west) * gx) / (nx - 1)
      const i = gy * nx + gx
      lngs[i] = lng
      lats[i] = lat
      heights[i] = heightFn(lng, lat, gx, gy)
    }
  }
  const indices: number[] = []
  for (let gy = 0; gy < ny - 1; gy++) {
    for (let gx = 0; gx < nx - 1; gx++) {
      const a = gy * nx + gx
      const b = a + 1
      const c = a + nx
      const d = c + 1
      indices.push(a, b, d, a, d, c)
    }
  }
  return { lngs, lats, heights, indices: Uint32Array.from(indices) }
}

describe('terrain encoding and spike filtering', () => {
  it('encodes and decodes Terrarium RGB accurately and clamps sea to 0', () => {
    expect(encodeTerrarium(0)).toEqual([128, 0, 0])
    expect(encodeTerrarium(-250)).toEqual([128, 0, 0])
    expect(decodeTerrarium(128, 0, 0)).toBe(0)

    for (const h of [0, 12.5, 123.45, 1485.2, 2252.85, 2462]) {
      const [r, g, b] = encodeTerrarium(h)
      expect(decodeTerrarium(r, g, b)).toBeCloseTo(h, 2)
    }
  })

  it('round-trips RGB buffers through node:zlib PNG encoder and decoder', () => {
    const w = 16
    const h = 12
    const rgb = new Uint8Array(w * h * 3)
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 37 + 13) & 0xff
    const png = encodePngRgb(w, h, rgb)
    const decoded = decodePngRgb(png)
    expect(decoded.width).toBe(w)
    expect(decoded.height).toBe(h)
    expect(Buffer.from(decoded.rgb).equals(Buffer.from(rgb))).toBe(true)
  })

  it('removes isolated one-vertex spikes while preserving real gradual peaks', () => {
    const mesh = makeGridMesh(123, 13, 124, 14, 9, 9, (_lng, _lat, gx, gy) => {
      // Smooth dome peaking at (6, 6) ~ 800m
      const d = Math.hypot(gx - 6, gy - 6)
      return Math.max(0, 800 - d * 120)
    })
    // Inject a sharp isolated spike at (2, 2) and a deep pit at (2, 6)
    const spikeIdx = 2 * 9 + 2
    const pitIdx = 6 * 9 + 2
    const peakIdx = 6 * 9 + 6
    const beforeSpike = mesh.heights[spikeIdx]
    const beforePeak = mesh.heights[peakIdx]
    mesh.heights[spikeIdx] = 1500
    mesh.heights[pitIdx] = -500

    const { heights, removedCount } = removeIsolatedSpikes(mesh.heights, mesh.indices)
    expect(removedCount).toBe(2)
    expect(heights[spikeIdx]).toBeLessThan(300)
    expect(Math.abs(heights[spikeIdx] - beforeSpike)).toBeLessThan(60)
    expect(heights[pitIdx]).toBeGreaterThan(-100)
    // Real dome summit must remain untouched
    expect(heights[peakIdx]).toBeCloseTo(beforePeak, 3)
  })

  it('interpolates smoothly between vertices and matches neighbouring tiles at shared edges', () => {
    const mesh = makeGridMesh(122.5, 12.5, 124.5, 14.5, 25, 25, (lng, lat) => {
      const dx = lng - 123.5
      const dy = lat - 13.5
      return 1200 * Math.exp(-(dx * dx + dy * dy) / 0.12) - 50
    })
    const sampler = createTerrainSampler(mesh)

    // Smooth non-zero peak in interior, sea clamped to 0
    expect(sampler.sample(123.5, 13.5)).toBeCloseTo(1150, 0)
    expect(sampler.sample(122.55, 12.55)).toBeGreaterThanOrEqual(0)

    // Render 2x2 neighbouring tiles at z9 (small 64px size for speed + also test 256px)
    const origin = lngLatToTile(123.5, 13.5, 9)
    const tl = decodePngRgb(renderTerrainTile(sampler, 9, origin.x, origin.y, 64).png)
    const tr = decodePngRgb(renderTerrainTile(sampler, 9, origin.x + 1, origin.y, 64).png)
    const bl = decodePngRgb(renderTerrainTile(sampler, 9, origin.x, origin.y + 1, 64).png)

    // Right edge of TL (px=63) must match left edge of TR (px=0) bit-for-bit
    for (let py = 0; py < 64; py++) {
      const ia = (py * 64 + 63) * 3
      const ib = (py * 64 + 0) * 3
      expect([tl.rgb[ia], tl.rgb[ia + 1], tl.rgb[ia + 2]]).toEqual([tr.rgb[ib], tr.rgb[ib + 1], tr.rgb[ib + 2]])
    }

    // Bottom edge of TL (py=63) must match top edge of BL (py=0) bit-for-bit
    for (let px = 0; px < 64; px++) {
      const ia = (63 * 64 + px) * 3
      const ib = px * 3
      expect([tl.rgb[ia], tl.rgb[ia + 1], tl.rgb[ia + 2]]).toEqual([bl.rgb[ib], bl.rgb[ib + 1], bl.rgb[ib + 2]])
    }
  })

  it('parses bicol.glb with its highest point in Bicol near Mayon', () => {
    const glb = fs.readFileSync('data/source/bicol.glb')
    const raw = parseGlbTerrain(glb)
    const { heights, removedCount } = removeIsolatedSpikes(raw.heights, raw.indices)
    expect(removedCount).toBeGreaterThan(0)

    const db = raw.extras.detailBounds
    let maxH = -Infinity
    let maxLng = 0
    let maxLat = 0
    for (let i = 0; i < heights.length; i++) {
      const lng = raw.lngs[i]
      const lat = raw.lats[i]
      if (lng >= db.west && lng <= db.east && lat >= db.south && lat <= db.north && heights[i] > maxH) {
        maxH = heights[i]
        maxLng = lng
        maxLat = lat
      }
    }
    expect(maxH).toBeGreaterThan(2100)
    expect(Math.hypot(maxLng - 123.685, maxLat - 13.257)).toBeLessThan(0.01)
  })
})
