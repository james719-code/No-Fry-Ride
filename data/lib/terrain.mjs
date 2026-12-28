import { deflateSync, inflateSync } from 'node:zlib'

const RAD_TO_DEG = 180 / Math.PI
const PNG_SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])

// Precompute CRC32 table for PNG chunk checksums
const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC_TABLE[n] = c >>> 0
}

function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii')
  const body = new Uint8Array(4 + data.length)
  body.set(typeBytes, 0)
  body.set(data, 4)
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength)
  view.setUint32(0, data.length, false)
  chunk.set(body, 4)
  view.setUint32(8 + data.length, crc32(body), false)
  return chunk
}

/**
 * Encode 8-bit RGB pixel buffer (length = width * height * 3) as a PNG using node:zlib.
 * Uses PNG Sub filter (type 1) for compact elevation tile encoding.
 *
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rgb
 * @returns {Uint8Array}
 */
export function encodePngRgb(width, height, rgb) {
  const rowBytes = width * 3
  const raw = new Uint8Array((rowBytes + 1) * height)
  for (let y = 0; y < height; y++) {
    const srcRow = y * rowBytes
    const dstRow = y * (rowBytes + 1)
    raw[dstRow] = 1 // Sub filter
    raw[dstRow + 1] = rgb[srcRow]
    raw[dstRow + 2] = rgb[srcRow + 1]
    raw[dstRow + 3] = rgb[srcRow + 2]
    for (let x = 3; x < rowBytes; x++) {
      raw[dstRow + 1 + x] = (rgb[srcRow + x] - rgb[srcRow + x - 3]) & 0xff
    }
  }

  const compressed = deflateSync(raw, { level: 6 })

  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, width, false)
  ihdrView.setUint32(4, height, false)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB color type
  ihdr[10] = 0 // deflate compression
  ihdr[11] = 0 // adaptive filtering
  ihdr[12] = 0 // no interlace

  const ihdrChunk = makePngChunk('IHDR', ihdr)
  const idatChunk = makePngChunk('IDAT', compressed)
  const iendChunk = makePngChunk('IEND', new Uint8Array(0))

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  )
  let offset = 0
  out.set(PNG_SIGNATURE, offset)
  offset += PNG_SIGNATURE.length
  out.set(ihdrChunk, offset)
  offset += ihdrChunk.length
  out.set(idatChunk, offset)
  offset += idatChunk.length
  out.set(iendChunk, offset)
  return out
}

function paethPredictor(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

/**
 * Decode an 8-bit RGB PNG back into `{ width, height, rgb }`.
 *
 * @param {Uint8Array | Buffer} pngBytes
 * @returns {{ width: number, height: number, rgb: Uint8Array }}
 */
export function decodePngRgb(pngBytes) {
  const bytes = pngBytes instanceof Uint8Array ? pngBytes : new Uint8Array(pngBytes)
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('Invalid PNG signature')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 8
  let width = 0
  let height = 0
  const idatParts = []

  while (pos + 8 <= bytes.length) {
    const len = view.getUint32(pos, false)
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7])
    const dataStart = pos + 8
    const dataEnd = dataStart + len
    if (type === 'IHDR') {
      width = view.getUint32(dataStart, false)
      height = view.getUint32(dataStart + 4, false)
      const bitDepth = bytes[dataStart + 8]
      const colorType = bytes[dataStart + 9]
      if (bitDepth !== 8 || colorType !== 2) {
        throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`)
      }
    } else if (type === 'IDAT') {
      idatParts.push(bytes.subarray(dataStart, dataEnd))
    } else if (type === 'IEND') {
      break
    }
    pos = dataEnd + 4
  }

  const totalIdat = idatParts.reduce((s, p) => s + p.length, 0)
  const idat = new Uint8Array(totalIdat)
  let off = 0
  for (const part of idatParts) {
    idat.set(part, off)
    off += part.length
  }

  const raw = inflateSync(idat)
  const rowBytes = width * 3
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)]
    const srcRow = y * (rowBytes + 1) + 1
    const dstRow = y * rowBytes
    const prevRow = (y - 1) * rowBytes
    for (let x = 0; x < rowBytes; x++) {
      const filt = raw[srcRow + x]
      const left = x >= 3 ? rgb[dstRow + x - 3] : 0
      const up = y > 0 ? rgb[prevRow + x] : 0
      const upLeft = x >= 3 && y > 0 ? rgb[prevRow + x - 3] : 0
      let val = filt
      if (filter === 1) val = (filt + left) & 0xff
      else if (filter === 2) val = (filt + up) & 0xff
      else if (filter === 3) val = (filt + ((left + up) >> 1)) & 0xff
      else if (filter === 4) val = (filt + paethPredictor(left, up, upLeft)) & 0xff
      else if (filter !== 0) throw new Error(`Unsupported PNG filter: ${filter}`)
      rgb[dstRow + x] = val
    }
  }

  return { width, height, rgb }
}

/**
 * Encode elevation in metres (clamped to >= 0) into Terrarium RGB `[r, g, b]`.
 * Formula: height = R*256 + G + B/256 - 32768
 *
 * @param {number} heightMeters
 * @returns {[number, number, number]}
 */
export function encodeTerrarium(heightMeters) {
  const clamped = Number.isFinite(heightMeters)
    ? Math.max(0, Math.min(32767.99609375, heightMeters))
    : 0
  const v = Math.round((clamped + 32768) * 256)
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]
}

/**
 * Decode Terrarium RGB into elevation in metres.
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number}
 */
export function decodeTerrarium(r, g, b) {
  return r * 256 + g + b / 256 - 32768
}

/**
 * Parse a GLB 2.0 terrain model (such as `data/source/bicol.glb`).
 * Reads scene extras (`origin`, `metersPerDegree`, `metersPerLongitude`, `detailBounds`, `bounds`)
 * and extracts the Terrain mesh vertices into WGS84 `(lng, lat, height)` + triangle indices.
 *
 * @param {Buffer | Uint8Array} glbBuffer
 */
export function parseGlbTerrain(glbBuffer) {
  const buf = glbBuffer instanceof Uint8Array ? glbBuffer : new Uint8Array(glbBuffer)
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)

  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3])
  if (magic !== 'glTF') throw new Error(`Not a GLB file (magic=${magic})`)
  const version = view.getUint32(4, true)
  if (version !== 2) throw new Error(`Unsupported GLB version: ${version}`)

  const jsonLen = view.getUint32(12, true)
  const jsonType = view.getUint32(16, true)
  if (jsonType !== 0x4e4f534a) throw new Error('Expected JSON chunk first in GLB')

  const gltf = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLen)))
  const binHeaderOffset = 20 + jsonLen
  const binType = view.getUint32(binHeaderOffset + 4, true)
  if (binType !== 0x004e4942) throw new Error('Expected BIN chunk second in GLB')
  const binStart = binHeaderOffset + 8

  const scene = gltf.scenes[gltf.scene ?? 0]
  const extras = scene?.extras
  if (!extras?.origin || !extras?.metersPerDegree || !extras?.metersPerLongitude) {
    throw new Error('GLB scene extras missing origin / metersPerDegree / metersPerLongitude')
  }

  const terrainNode =
    gltf.nodes.find((n) => n.name === 'Terrain' && n.mesh != null) ??
    gltf.nodes.find((n) => n.mesh != null)
  if (!terrainNode) throw new Error('No mesh node found in GLB')

  const primitive = gltf.meshes[terrainNode.mesh].primitives[0]
  const posAccessor = gltf.accessors[primitive.attributes.POSITION]
  const idxAccessor = gltf.accessors[primitive.indices]
  const posBV = gltf.bufferViews[posAccessor.bufferView]
  const idxBV = gltf.bufferViews[idxAccessor.bufferView]

  const posByteOffset = buf.byteOffset + binStart + (posBV.byteOffset ?? 0) + (posAccessor.byteOffset ?? 0)
  const idxByteOffset = buf.byteOffset + binStart + (idxBV.byteOffset ?? 0) + (idxAccessor.byteOffset ?? 0)

  const pos = new Float32Array(buf.buffer, posByteOffset, posAccessor.count * 3)
  let indices
  if (idxAccessor.componentType === 5125) {
    indices = new Uint32Array(buf.buffer, idxByteOffset, idxAccessor.count)
  } else if (idxAccessor.componentType === 5123) {
    const u16 = new Uint16Array(buf.buffer, idxByteOffset, idxAccessor.count)
    indices = Uint32Array.from(u16)
  } else {
    throw new Error(`Unsupported index componentType: ${idxAccessor.componentType}`)
  }

  const [origLng, origLat] = extras.origin
  const mpLat = extras.metersPerDegree
  const mpLng = extras.metersPerLongitude
  const nVerts = posAccessor.count
  const lngs = new Float64Array(nVerts)
  const lats = new Float64Array(nVerts)
  const heights = new Float32Array(nVerts)

  for (let i = 0; i < nVerts; i++) {
    lngs[i] = origLng + pos[i * 3] / mpLng
    heights[i] = pos[i * 3 + 1]
    lats[i] = origLat - pos[i * 3 + 2] / mpLat
  }

  return {
    lngs,
    lats,
    heights,
    indices,
    extras,
  }
}

/**
 * Remove isolated one-vertex spikes and pits by comparing each vertex against
 * its mesh-adjacent neighbours and replacing outliers with the neighbour median.
 *
 * @param {Float32Array} heights
 * @param {Uint32Array | number[]} indices
 * @param {{ spikeThreshold?: number, spikeMedianThreshold?: number, lowNeighborSpike?: number }} [options]
 * @returns {{ heights: Float32Array, removedCount: number }}
 */
export function removeIsolatedSpikes(heights, indices, options = {}) {
  const spikeThreshold = options.spikeThreshold ?? 220
  const spikeMedianThreshold = options.spikeMedianThreshold ?? 250
  const lowNeighborSpike = options.lowNeighborSpike ?? 150

  const nVerts = heights.length
  /** @type {Array<Set<number>>} */
  const adj = Array.from({ length: nVerts }, () => new Set())
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]
    const b = indices[i + 1]
    const c = indices[i + 2]
    adj[a].add(b)
    adj[a].add(c)
    adj[b].add(a)
    adj[b].add(c)
    adj[c].add(a)
    adj[c].add(b)
  }

  const cleaned = new Float32Array(heights)
  let removedCount = 0

  for (let i = 0; i < nVerts; i++) {
    const nbrs = adj[i]
    if (nbrs.size < 3) continue
    const ny = []
    for (const j of nbrs) ny.push(heights[j])
    ny.sort((a, b) => a - b)

    const y = heights[i]
    const minN = ny[0]
    const maxN = ny[ny.length - 1]
    const mid = ny.length >> 1
    const medN = ny.length % 2 === 1 ? ny[mid] : (ny[mid - 1] + ny[mid]) / 2

    const isPositiveSpike =
      (y - maxN > spikeThreshold && y - medN > spikeMedianThreshold) ||
      (y - maxN > lowNeighborSpike && maxN < 50)
    const isNegativeSpike =
      (minN - y > spikeThreshold && medN - y > spikeMedianThreshold) ||
      (minN - y > lowNeighborSpike && minN > 0)

    if (isPositiveSpike || isNegativeSpike) {
      cleaned[i] = medN
      removedCount++
    }
  }

  return { heights: cleaned, removedCount }
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

/**
 * Build a smooth, seam-free triangle-mesh elevation sampler over `(lng, lat)`.
 * Uses area-weighted vertex gradients and monotonicity-clamped cubic Bezier triangles
 * (scalar PN-triangles) so the surface is exact at vertices, exact on planes,
 * continuous across shared edges, free of overshoot, and clamped to >= 0 (sea level).
 *
 * @param {{ lngs: Float64Array | number[], lats: Float64Array | number[], heights: Float32Array | number[], indices: Uint32Array | number[] }} mesh
 */
export function createTerrainSampler(mesh) {
  const { lngs, lats, heights, indices } = mesh
  const nVerts = lngs.length
  const nTris = indices.length / 3

  // 1. Compute area-weighted per-vertex gradients [dh/dlng, dh/dlat]
  const gradX = new Float64Array(nVerts)
  const gradY = new Float64Array(nVerts)
  const weightSum = new Float64Array(nVerts)

  let minLng = Infinity
  let minLat = Infinity
  let maxLng = -Infinity
  let maxLat = -Infinity

  for (let i = 0; i < nVerts; i++) {
    const x = lngs[i]
    const y = lats[i]
    if (x < minLng) minLng = x
    if (x > maxLng) maxLng = x
    if (y < minLat) minLat = y
    if (y > maxLat) maxLat = y
  }

  for (let t = 0; t < nTris; t++) {
    const i0 = indices[t * 3]
    const i1 = indices[t * 3 + 1]
    const i2 = indices[t * 3 + 2]
    const x0 = lngs[i0], y0 = lats[i0], h0 = heights[i0]
    const x1 = lngs[i1], y1 = lats[i1], h1 = heights[i1]
    const x2 = lngs[i2], y2 = lats[i2], h2 = heights[i2]

    const e1x = x1 - x0, e1y = y1 - y0, dh1 = h1 - h0
    const e2x = x2 - x0, e2y = y2 - y0, dh2 = h2 - h0
    const det = e1x * e2y - e1y * e2x
    const area2 = Math.abs(det)
    if (area2 < 1e-18) continue

    const gx = (dh1 * e2y - dh2 * e1y) / det
    const gy = (e1x * dh2 - e2x * dh1) / det

    gradX[i0] += gx * area2
    gradY[i0] += gy * area2
    weightSum[i0] += area2
    gradX[i1] += gx * area2
    gradY[i1] += gy * area2
    weightSum[i1] += area2
    gradX[i2] += gx * area2
    gradY[i2] += gy * area2
    weightSum[i2] += area2
  }

  for (let i = 0; i < nVerts; i++) {
    if (weightSum[i] > 0) {
      gradX[i] /= weightSum[i]
      gradY[i] /= weightSum[i]
    }
  }

  // 2. Build 2D spatial grid indexing triangles in (lng, lat)
  const spanLng = Math.max(1e-6, maxLng - minLng)
  const spanLat = Math.max(1e-6, maxLat - minLat)
  const targetCells = Math.min(320, Math.max(8, Math.round(Math.sqrt(nTris) * 0.7)))
  const cellLng = spanLng / targetCells
  const cellLat = spanLat / targetCells
  const gridW = Math.ceil(spanLng / cellLng) + 1
  const gridH = Math.ceil(spanLat / cellLat) + 1

  /** @type {Array<number[] | undefined>} */
  const grid = new Array(gridW * gridH)
  const clampGX = (c) => (c < 0 ? 0 : c >= gridW ? gridW - 1 : c)
  const clampGY = (c) => (c < 0 ? 0 : c >= gridH ? gridH - 1 : c)

  for (let t = 0; t < nTris; t++) {
    const i0 = indices[t * 3]
    const i1 = indices[t * 3 + 1]
    const i2 = indices[t * 3 + 2]
    const tMinX = Math.min(lngs[i0], lngs[i1], lngs[i2])
    const tMaxX = Math.max(lngs[i0], lngs[i1], lngs[i2])
    const tMinY = Math.min(lats[i0], lats[i1], lats[i2])
    const tMaxY = Math.max(lats[i0], lats[i1], lats[i2])

    const gx0 = clampGX(Math.floor((tMinX - minLng) / cellLng))
    const gx1 = clampGX(Math.floor((tMaxX - minLng) / cellLng))
    const gy0 = clampGY(Math.floor((tMinY - minLat) / cellLat))
    const gy1 = clampGY(Math.floor((tMaxY - minLat) / cellLat))

    for (let gy = gy0; gy <= gy1; gy++) {
      const row = gy * gridW
      for (let gx = gx0; gx <= gx1; gx++) {
        const idx = row + gx
        if (!grid[idx]) grid[idx] = [t]
        else grid[idx].push(t)
      }
    }
  }

  /**
   * Sample smooth interpolated elevation in metres at (lng, lat), clamped to >= 0.
   * @param {number} lng
   * @param {number} lat
   * @returns {number}
   */
  function sample(lng, lat) {
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) return 0
    const gx = clampGX(Math.floor((lng - minLng) / cellLng))
    const gy = clampGY(Math.floor((lat - minLat) / cellLat))
    const bucket = grid[gy * gridW + gx]
    if (!bucket) return 0

    const eps = -1e-9
    for (let k = 0; k < bucket.length; k++) {
      const t = bucket[k]
      const i0 = indices[t * 3]
      const i1 = indices[t * 3 + 1]
      const i2 = indices[t * 3 + 2]
      const x0 = lngs[i0], y0 = lats[i0]
      const x1 = lngs[i1], y1 = lats[i1]
      const x2 = lngs[i2], y2 = lats[i2]

      const v0x = x1 - x0, v0y = y1 - y0
      const v1x = x2 - x0, v1y = y2 - y0
      const det = v0x * v1y - v0y * v1x
      if (Math.abs(det) < 1e-18) continue

      const px = lng - x0
      const py = lat - y0
      const v = (px * v1y - py * v1x) / det
      if (v < eps || v > 1 - eps) continue
      const w = (v0x * py - v0y * px) / det
      if (w < eps) continue
      const u = 1 - v - w
      if (u < eps) continue

      // Clamp barycentric weights to [0, 1] for boundary stability
      const uu = u < 0 ? 0 : u
      const vv = v < 0 ? 0 : v
      const ww = w < 0 ? 0 : w
      const s = uu + vv + ww
      const bu = uu / s
      const bv = vv / s
      const bw = ww / s

      const h0 = heights[i0]
      const h1 = heights[i1]
      const h2 = heights[i2]

      const g0x = gradX[i0], g0y = gradY[i0]
      const g1x = gradX[i1], g1y = gradY[i1]
      const g2x = gradX[i2], g2y = gradY[i2]

      // Monotonicity-clamped cubic Bezier triangle control points
      const lo01 = Math.min(h0, h1), hi01 = Math.max(h0, h1)
      const lo12 = Math.min(h1, h2), hi12 = Math.max(h1, h2)
      const lo20 = Math.min(h2, h0), hi20 = Math.max(h2, h0)

      const b210 = clamp(h0 + (g0x * (x1 - x0) + g0y * (y1 - y0)) / 3, lo01, hi01)
      const b120 = clamp(h1 + (g1x * (x0 - x1) + g1y * (y0 - y1)) / 3, lo01, hi01)
      const b021 = clamp(h1 + (g1x * (x2 - x1) + g1y * (y2 - y1)) / 3, lo12, hi12)
      const b012 = clamp(h2 + (g2x * (x1 - x2) + g2y * (y1 - y2)) / 3, lo12, hi12)
      const b102 = clamp(h2 + (g2x * (x0 - x2) + g2y * (y0 - y2)) / 3, lo20, hi20)
      const b201 = clamp(h0 + (g0x * (x2 - x0) + g0y * (y2 - y0)) / 3, lo20, hi20)

      const eAvg = (b210 + b120 + b021 + b012 + b102 + b201) / 6
      const vAvg = (h0 + h1 + h2) / 3
      const loTri = Math.min(h0, h1, h2)
      const hiTri = Math.max(h0, h1, h2)
      const b111 = clamp(eAvg + (eAvg - vAvg) / 2, loTri, hiTri)

      const h =
        h0 * bu * bu * bu +
        h1 * bv * bv * bv +
        h2 * bw * bw * bw +
        3 *
          (b210 * bu * bu * bv +
            b120 * bu * bv * bv +
            b021 * bv * bv * bw +
            b012 * bv * bw * bw +
            b102 * bw * bw * bu +
            b201 * bw * bu * bu) +
        6 * b111 * bu * bv * bw

      return h > 0 ? h : 0
    }

    return 0
  }

  return { sample, bounds: { west: minLng, south: minLat, east: maxLng, north: maxLat } }
}

/**
 * Render a 256x256 (or custom size) Terrarium-encoded PNG tile for Web Mercator (z, x, y).
 * Pixel edges align strictly across neighbouring tiles:
 * pixel `px = size - 1` of (z, x, y) has the exact same longitude as `px = 0` of (z, x + 1, y),
 * and pixel `py = size - 1` of (z, x, y) has the exact same latitude as `py = 0` of (z, x, y + 1).
 *
 * @param {{ sample: (lng: number, lat: number) => number }} sampler
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @param {number} [tileSize=256]
 */
export function renderTerrainTile(sampler, z, x, y, tileSize = 256) {
  const n = 2 ** z
  const denom = tileSize - 1
  const rgb = new Uint8Array(tileSize * tileSize * 3)

  // Precompute column longitudes (exact shared endpoints at px=0 and px=denom)
  const colLng = new Float64Array(tileSize)
  for (let px = 0; px < tileSize; px++) {
    const mercX = px === denom ? (x + 1) / n : (x + px / denom) / n
    colLng[px] = mercX * 360 - 180
  }

  let maxHeight = 0
  let maxLng = colLng[0]
  let maxLat = 0

  for (let py = 0; py < tileSize; py++) {
    const mercY = py === denom ? (y + 1) / n : (y + py / denom) / n
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * mercY))) * RAD_TO_DEG
    const rowOff = py * tileSize * 3

    for (let px = 0; px < tileSize; px++) {
      const lng = colLng[px]
      const h = sampler.sample(lng, lat)
      if (h > maxHeight) {
        maxHeight = h
        maxLng = lng
        maxLat = lat
      }
      const v = Math.round((Math.max(0, Math.min(32767.99609375, h)) + 32768) * 256)
      const i = rowOff + px * 3
      rgb[i] = (v >> 16) & 0xff
      rgb[i + 1] = (v >> 8) & 0xff
      rgb[i + 2] = v & 0xff
    }
  }

  const png = encodePngRgb(tileSize, tileSize, rgb)
  return { png, rgb, maxHeight, maxLng, maxLat }
}
