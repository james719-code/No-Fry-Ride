/**
 * Lossless repacking of the road files, so gzip has far more to work with. Each column of whole
 * numbers is optionally stored as differences, then split so all the low bytes sit together, then
 * all the next bytes, and so on. `unpack` returns exactly the bytes that went in.
 */
export interface Column {
  count: number
  width: 2 | 4
  /** Store each value as the change from the one before it. */
  delta: boolean
}

interface Layout {
  /** Untouched bytes before the first column. */
  prefix: number
  columns: Column[]
}

const words = (bytes: Uint8Array, offset: number, { count, width }: Column): Uint16Array | Uint32Array =>
  width === 2
    ? new Uint16Array(bytes.buffer, bytes.byteOffset + offset, count)
    : new Uint32Array(bytes.buffer, bytes.byteOffset + offset, count)

/** `bytes` must start on a 4-byte boundary, as a fresh array does. */
export function pack(bytes: Uint8Array, layout: Layout): Uint8Array {
  const header = new TextEncoder().encode(JSON.stringify(layout))
  const out = new Uint8Array(4 + header.length + bytes.length)
  new DataView(out.buffer).setUint32(0, header.length, true)
  out.set(header, 4)
  const body = out.subarray(4 + header.length)
  body.set(bytes)

  let offset = layout.prefix
  for (const column of layout.columns) {
    const { count, width, delta } = column
    const values = words(bytes, offset, column)
    const spare = 32 - 8 * width
    let before = 0
    for (let i = 0; i < count; i++) {
      let v = values[i]
      if (delta) {
        // Shifting by the unused bits keeps the sign when a 16-bit change wraps round.
        const step = ((v - before) << spare) >> spare
        before = v
        v = (step << 1) ^ (step >> 31)
      }
      for (let b = 0; b < width; b++) body[offset + b * count + i] = v >>> (8 * b)
    }
    offset += count * width
  }
  return out
}

export function unpack(packed: Uint8Array): ArrayBuffer {
  const headerLength = new DataView(packed.buffer, packed.byteOffset).getUint32(0, true)
  const layout = JSON.parse(new TextDecoder().decode(packed.subarray(4, 4 + headerLength))) as Layout
  const body = packed.subarray(4 + headerLength)
  const out = body.slice()

  let offset = layout.prefix
  for (const column of layout.columns) {
    const { count, width, delta } = column
    const values = words(out, offset, column)
    // The values are written over the bytes they came from, so always read from `body`.
    let before = 0
    for (let i = 0; i < count; i++) {
      let v = 0
      for (let b = 0; b < width; b++) v |= body[offset + b * count + i] << (8 * b)
      if (delta) {
        before = (before + ((v >>> 1) ^ -(v & 1))) | 0
        v = before
      }
      values[i] = v
    }
    offset += count * width
  }
  return out.buffer
}

/** File layout: see `parseRoadHeights` in roads.ts. */
export function packHeights(bytes: Uint8Array): Uint8Array {
  return pack(bytes, { prefix: 4, columns: [{ count: (bytes.length - 4) / 2, width: 2, delta: true }] })
}

/** Column order follows `parseRoads` in roads.ts. */
export function packRoads(bytes: Uint8Array): Uint8Array {
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true)
  const { nodes, edges, points } = JSON.parse(
    new TextDecoder().decode(bytes.subarray(4, 4 + headerLength)),
  ) as Record<'nodes' | 'edges' | 'points', number>
  const column = (count: number, delta = true): Column => ({ count, width: 4, delta })
  return pack(bytes, {
    prefix: 4 + headerLength,
    columns: [
      column(nodes), column(nodes), // node lng, lat
      column(edges), column(edges), // from, to
      column(edges + 1), // first shape point
      column(edges, false), column(edges, false), // length, duration
      column(points), column(points), // shape lng, lat
    ],
  })
}
