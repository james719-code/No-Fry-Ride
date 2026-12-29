export interface RoadGraph {
  nodeLng: Int32Array
  nodeLat: Int32Array
  edgeFrom: Uint32Array
  edgeTo: Uint32Array
  edgePointStart: Uint32Array
  edgeLength: Uint32Array
  edgeDuration: Uint32Array
  pointLng: Int32Array
  pointLat: Int32Array
  restrictions: Uint32Array
  edgeFlags: Uint8Array
  /** Height of each shape point in tenths of a metre, from a separate file. */
  pointHeight?: Uint16Array
}

interface RoadHeader {
  version: number
  nodes: number
  edges: number
  points: number
  restrictions: number
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && Number.isSafeInteger(value)
}

function parseHeader(raw: unknown): RoadHeader {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Invalid road file: header must be an object')
  }
  const obj = raw as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`Invalid road file: unsupported version ${String(obj.version)}`)
  }
  if (
    !isNonNegativeInt(obj.nodes) ||
    !isNonNegativeInt(obj.edges) ||
    !isNonNegativeInt(obj.points) ||
    !isNonNegativeInt(obj.restrictions)
  ) {
    throw new Error('Invalid road file: header counts must be non-negative integers')
  }
  return {
    version: 1,
    nodes: obj.nodes,
    edges: obj.edges,
    points: obj.points,
    restrictions: obj.restrictions,
  }
}

/**
 * Reads the road heights file: a count (uint32) and then one uint16 per shape point, in tenths of
 * a metre. Returns undefined unless it belongs to this road file.
 */
export function parseRoadHeights(buffer: ArrayBuffer, points: number): Uint16Array | undefined {
  if (buffer.byteLength !== 4 + points * 2) return undefined
  if (new DataView(buffer).getUint32(0, true) !== points) return undefined
  return new Uint16Array(buffer, 4, points)
}

export function parseRoads(buffer: ArrayBuffer): RoadGraph {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 8) {
    throw new Error('Invalid road file: buffer too small')
  }

  const view = new DataView(buffer)
  const headerLen = view.getUint32(0, true)
  const dataOffset = 4 + headerLen

  if (headerLen === 0 || dataOffset > buffer.byteLength || dataOffset % 4 !== 0) {
    throw new Error('Invalid road file: malformed header length')
  }

  let parsed: unknown
  try {
    const headerText = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 4, headerLen))
    parsed = JSON.parse(headerText)
  } catch {
    throw new Error('Invalid road file: header is not valid UTF-8 JSON')
  }

  const { nodes, edges, points, restrictions: restrictionCount } = parseHeader(parsed)

  const wordCount =
    nodes * 2 +
    edges * 4 +
    (edges + 1) +
    points * 2 +
    restrictionCount * 3
  const expectedByteLength = dataOffset + wordCount * 4 + edges

  if (buffer.byteLength !== expectedByteLength) {
    throw new Error(
      `Invalid road file: expected ${expectedByteLength} bytes, got ${buffer.byteLength}`,
    )
  }

  let offset = dataOffset
  const takeInt32 = (count: number): Int32Array => {
    const arr = new Int32Array(buffer, offset, count)
    offset += count * 4
    return arr
  }
  const takeUint32 = (count: number): Uint32Array => {
    const arr = new Uint32Array(buffer, offset, count)
    offset += count * 4
    return arr
  }

  const nodeLng = takeInt32(nodes)
  const nodeLat = takeInt32(nodes)
  const edgeFrom = takeUint32(edges)
  const edgeTo = takeUint32(edges)
  const edgePointStart = takeUint32(edges + 1)
  const edgeLength = takeUint32(edges)
  const edgeDuration = takeUint32(edges)
  const pointLng = takeInt32(points)
  const pointLat = takeInt32(points)
  const restrictions = takeUint32(restrictionCount * 3)
  const edgeFlags = new Uint8Array(buffer, offset, edges)

  if (edgePointStart[0] !== 0 || edgePointStart[edges] !== points) {
    throw new Error('Invalid road file: edgePointStart bounds mismatch')
  }

  for (let e = 0; e < edges; e++) {
    if (edgeFrom[e] >= nodes || edgeTo[e] >= nodes) {
      throw new Error(`Invalid road file: edge ${e} references out-of-range node`)
    }
    if (edgePointStart[e + 1] < edgePointStart[e] + 2) {
      throw new Error(`Invalid road file: edge ${e} has fewer than 2 shape points`)
    }
  }

  for (let r = 0; r < restrictionCount; r++) {
    const base = r * 3
    if (
      restrictions[base] >= edges ||
      restrictions[base + 1] >= nodes ||
      restrictions[base + 2] >= edges
    ) {
      throw new Error(`Invalid road file: restriction ${r} out of range`)
    }
  }

  return {
    nodeLng,
    nodeLat,
    edgeFrom,
    edgeTo,
    edgePointStart,
    edgeLength,
    edgeDuration,
    pointLng,
    pointLat,
    restrictions,
    edgeFlags,
  }
}
