const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * Compute bundle name for a tile (z, x, y):
 * - z0..z9: "base"
 * - z10..z12: "10-{px}-{py}"
 * - z13..z15: "13-{px}-{py}"
 *
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @returns {string}
 */
export function bundleNameForTile(z, x, y) {
  if (z <= 9) return 'base'
  if (z <= 12) {
    const shift = z - 10
    return `10-${x >> shift}-${y >> shift}`
  }
  const shift = z - 13
  return `13-${x >> shift}-${y >> shift}`
}

/**
 * Pack a map or iterable of [key, Uint8Array] pairs into a binary tile bundle:
 * - uint32 LE header length H
 * - H bytes UTF-8 JSON `{ "z/x/y": [offset, length], ... }` with offsets from end of header
 * - raw tile bytes concatenated in order
 *
 * @param {Map<string, Uint8Array> | Iterable<[string, Uint8Array]>} entries
 * @returns {Uint8Array}
 */
export function packBundle(entries) {
  const list = Array.isArray(entries) ? entries : [...entries]
  list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))

  /** @type {Record<string, [number, number]>} */
  const index = {}
  let dataLength = 0
  const chunks = []

  for (const [key, raw] of list) {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
    index[key] = [dataLength, bytes.byteLength]
    dataLength += bytes.byteLength
    chunks.push(bytes)
  }

  const headerBytes = encoder.encode(JSON.stringify(index))
  const totalLength = 4 + headerBytes.byteLength + dataLength
  const out = new Uint8Array(totalLength)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)

  view.setUint32(0, headerBytes.byteLength, true)
  out.set(headerBytes, 4)

  let offset = 4 + headerBytes.byteLength
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }

  return out
}

/**
 * Read a binary tile bundle into a Map of `"z/x/y" -> Uint8Array`.
 *
 * @param {ArrayBuffer | Uint8Array} buffer
 * @returns {Map<string, Uint8Array>}
 */
export function readBundle(buffer) {
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : buffer instanceof ArrayBuffer
        ? new Uint8Array(buffer)
        : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)

  if (bytes.byteLength < 4) {
    throw new Error('Invalid bundle: buffer shorter than 4 bytes')
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const headerLen = view.getUint32(0, true)
  if (headerLen === 0 || 4 + headerLen > bytes.byteLength) {
    throw new Error(`Invalid bundle: header length ${headerLen} exceeds buffer size ${bytes.byteLength}`)
  }

  const headerText = decoder.decode(bytes.subarray(4, 4 + headerLen))
  const index = JSON.parse(headerText)
  if (!index || typeof index !== 'object' || Array.isArray(index)) {
    throw new Error('Invalid bundle: header JSON must be an object')
  }

  const dataStart = 4 + headerLen
  const tiles = new Map()
  for (const [key, entry] of Object.entries(index)) {
    if (!Array.isArray(entry) || entry.length !== 2) {
      throw new Error(`Invalid bundle entry for ${key}`)
    }
    const [offset, length] = entry
    if (offset < 0 || length < 0 || dataStart + offset + length > bytes.byteLength) {
      throw new Error(`Invalid bundle slice for ${key}: [${offset}, ${length}]`)
    }
    tiles.set(key, bytes.subarray(dataStart + offset, dataStart + offset + length))
  }
  return tiles
}
