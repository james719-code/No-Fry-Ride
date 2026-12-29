import { asset } from '@/lib/asset'
import type * as maplibregl from 'maplibre-gl'

export const MAX_VECTOR_ZOOM = 15
export const DEFAULT_MAX_CACHED_BUNDLES = 60

/** Bicol region bounding box used across tiles, map bounds, and probes. */
export const BICOL_MAP_BOUNDS: [[number, number], [number, number]] = [
  [121.5, 11.0],
  [125.2, 15.2],
]

/** Default terrain probe tile (z5 tile covering Bicol / Mayon). */
const TERRAIN_PROBE_PATH = asset('/map/terrain/5/26/14.png')
const TILES_MANIFEST_PATH = asset('/map/tiles.json')

export interface TileCoords {
  z: number
  x: number
  y: number
}

export interface TilesManifest {
  version: number
  minzoom: number
  maxzoom: number
  source?: string
  bundles: string[]
}

export interface ParsedBundle {
  index: Record<string, [number, number]>
  dataOffset: number
  buffer: ArrayBuffer
}

export interface MapDataAvailability {
  hasVectorTiles: boolean
  hasTerrain: boolean
  bundles: Set<string> | null
}

export interface BundleTileLoaderOptions {
  baseUrl?: string
  /** Known bundle names from /map/tiles.json. If null, any valid bundle may be fetched. */
  bundles?: Set<string> | null
  maxCacheSize?: number
  fetchFn?: typeof fetch
}

export interface BundleTileLoader {
  loadTile(z: number, x: number, y: number): Promise<ArrayBuffer>
  setAvailableBundles(bundles: Set<string> | null): void
  clearCache(): void
  readonly cacheSize: number
}

/**
 * Pure mapping from a slippy-map tile (z, x, y) to its Bicol bundle name:
 * - z0..z9: "base"
 * - z10..z12: "10-{px}-{py}"
 * - z13..z15: "13-{px}-{py}"
 * Returns null for out-of-range coordinates.
 */
export function tileToBundleName(z: number, x: number, y: number): string | null {
  if (
    !Number.isInteger(z) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    z < 0 ||
    z > MAX_VECTOR_ZOOM
  ) {
    return null
  }
  const limit = 1 << z
  if (x < 0 || y < 0 || x >= limit || y >= limit) {
    return null
  }

  if (z <= 9) {
    return 'base'
  }
  if (z <= 12) {
    const shift = z - 10
    return `10-${x >>> shift}-${y >>> shift}`
  }
  const shift = z - 13
  return `13-${x >>> shift}-${y >>> shift}`
}

/** Parses a `bicol://{z}/{x}/{y}` (or `bicol://tiles/{z}/{x}/{y}`) tile URL. */
export function parseTileUrl(url: string): TileCoords | null {
  const match = /^bicol:\/\/(?:tiles\/)?(\d+)\/(\d+)\/(\d+)(?:\.[a-z0-9]+)?(?:\?.*)?$/i.exec(
    url.trim(),
  )
  if (!match) return null
  const z = Number(match[1])
  const x = Number(match[2])
  const y = Number(match[3])
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) {
    return null
  }
  return { z, x, y }
}

/**
 * Parses a binary bundle:
 * uint32 LE header length H, followed by H bytes of UTF-8 JSON index
 * `{ "z/x/y": [offset, length] }`, followed by tile payloads.
 */
export function parseBundle(buffer: ArrayBuffer): ParsedBundle | null {
  if (buffer.byteLength < 4) return null
  const view = new DataView(buffer)
  const headerLen = view.getUint32(0, true)
  const dataOffset = 4 + headerLen
  if (headerLen === 0 || dataOffset > buffer.byteLength) return null

  try {
    const headerBytes = new Uint8Array(buffer, 4, headerLen)
    const headerText = new TextDecoder().decode(headerBytes)
    const parsed: unknown = JSON.parse(headerText)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    return {
      index: parsed as Record<string, [number, number]>,
      dataOffset,
      buffer,
    }
  } catch {
    return null
  }
}

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
}

/** Unzips gzip-compressed tile bytes using the Web Streams DecompressionStream API. */
export async function gunzipBytes(bytes: Uint8Array): Promise<ArrayBuffer> {
  if (bytes.byteLength === 0) return new ArrayBuffer(0)
  if (!isGzipBytes(bytes)) {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    return copy.buffer
  }

  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}

function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return false
  return contentType.toLowerCase().includes('text/html')
}

function resolveBase(baseUrl: string, path: string): string {
  if (!baseUrl) return path
  const trimmed = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl
  return `${trimmed}${path}`
}

/**
 * Checks whether local `/map/tiles.json` and terrain PNGs exist,
 * validating response content types so SPA HTML fallbacks are treated as missing.
 */
export async function checkMapDataAvailability(
  baseUrl = '',
  fetchFn: typeof fetch = fetch,
): Promise<MapDataAvailability> {
  const [tilesResult, terrainResult] = await Promise.all([
    fetchTilesManifest(baseUrl, fetchFn),
    probeTerrainTile(baseUrl, fetchFn),
  ])

  return {
    hasVectorTiles: tilesResult !== null,
    hasTerrain: terrainResult,
    bundles: tilesResult,
  }
}

async function fetchTilesManifest(
  baseUrl: string,
  fetchFn: typeof fetch,
): Promise<Set<string> | null> {
  try {
    const res = await fetchFn(resolveBase(baseUrl, TILES_MANIFEST_PATH))
    if (!res.ok) return null
    const contentType = res.headers.get('content-type')
    if (isHtmlContentType(contentType)) return null
    if (contentType && !contentType.toLowerCase().includes('json')) {
      return null
    }
    const raw: unknown = await res.json()
    if (
      !raw ||
      typeof raw !== 'object' ||
      !Array.isArray((raw as Partial<TilesManifest>).bundles)
    ) {
      return null
    }
    const bundles = (raw as TilesManifest).bundles.filter(
      (name): name is string => typeof name === 'string' && name.length > 0,
    )
    return new Set(bundles)
  } catch {
    return null
  }
}

async function probeTerrainTile(
  baseUrl: string,
  fetchFn: typeof fetch,
): Promise<boolean> {
  try {
    const res = await fetchFn(resolveBase(baseUrl, TERRAIN_PROBE_PATH), {
      method: 'HEAD',
    })
    if (!res.ok) return false
    const contentType = res.headers.get('content-type')
    if (!contentType || isHtmlContentType(contentType)) return false
    return contentType.toLowerCase().includes('image/png')
  } catch {
    return false
  }
}

/**
 * Creates a tile loader backed by Bicol bundle files.
 * Shares in-flight fetches per bundle and keeps at most `maxCacheSize` (default 60)
 * most recently used bundles in memory.
 */
export function createBundleTileLoader(
  options: BundleTileLoaderOptions = {},
): BundleTileLoader {
  const baseUrl = options.baseUrl ?? ''
  const maxCacheSize = Math.max(1, options.maxCacheSize ?? DEFAULT_MAX_CACHED_BUNDLES)
  const fetchFn = options.fetchFn ?? fetch

  let availableBundles: Set<string> | null = options.bundles ?? null
  const cache = new Map<string, ParsedBundle | null>()
  const inFlight = new Map<string, Promise<ParsedBundle | null>>()

  function getCached(bundleName: string): ParsedBundle | null | undefined {
    if (!cache.has(bundleName)) return undefined
    const value = cache.get(bundleName) ?? null
    // Refresh recency for LRU eviction.
    cache.delete(bundleName)
    cache.set(bundleName, value)
    return value
  }

  function setCached(bundleName: string, value: ParsedBundle | null): void {
    if (cache.has(bundleName)) {
      cache.delete(bundleName)
    } else if (cache.size >= maxCacheSize) {
      const oldestKey = cache.keys().next().value
      if (oldestKey !== undefined) {
        cache.delete(oldestKey)
      }
    }
    cache.set(bundleName, value)
  }

  function fetchBundle(bundleName: string): Promise<ParsedBundle | null> {
    const cached = getCached(bundleName)
    if (cached !== undefined) {
      return Promise.resolve(cached)
    }

    const pending = inFlight.get(bundleName)
    if (pending) {
      return pending
    }

    const promise = (async (): Promise<ParsedBundle | null> => {
      try {
        const url = resolveBase(baseUrl, asset(`/map/tiles/${bundleName}.bin`))
        const res = await fetchFn(url)
        if (!res.ok) return null
        if (isHtmlContentType(res.headers.get('content-type'))) return null
        const buf = await res.arrayBuffer()
        const parsed = parseBundle(buf)
        setCached(bundleName, parsed)
        return parsed
      } catch {
        return null
      } finally {
        inFlight.delete(bundleName)
      }
    })()

    inFlight.set(bundleName, promise)
    return promise
  }

  return {
    async loadTile(z: number, x: number, y: number): Promise<ArrayBuffer> {
      const bundleName = tileToBundleName(z, x, y)
      if (!bundleName) return new ArrayBuffer(0)

      if (availableBundles !== null && !availableBundles.has(bundleName)) {
        return new ArrayBuffer(0)
      }

      const bundle = await fetchBundle(bundleName)
      if (!bundle) return new ArrayBuffer(0)

      const entry = bundle.index[`${z}/${x}/${y}`]
      if (!Array.isArray(entry) || entry.length < 2) {
        return new ArrayBuffer(0)
      }

      const [offset, length] = entry
      const start = bundle.dataOffset + offset
      const end = start + length
      if (
        !Number.isFinite(offset) ||
        !Number.isFinite(length) ||
        offset < 0 ||
        length <= 0 ||
        end > bundle.buffer.byteLength
      ) {
        return new ArrayBuffer(0)
      }

      try {
        const slice = new Uint8Array(bundle.buffer, start, length)
        return await gunzipBytes(slice)
      } catch {
        return new ArrayBuffer(0)
      }
    },

    setAvailableBundles(bundles: Set<string> | null): void {
      availableBundles = bundles
    },

    clearCache(): void {
      cache.clear()
      inFlight.clear()
    },

    get cacheSize(): number {
      return cache.size
    },
  }
}

let activeLoader: BundleTileLoader | null = null
let protocolRegistered = false

/**
 * Registers the `bicol://` protocol with MapLibre and wires it to a shared bundle loader.
 * Safe to call repeatedly; updates the active loader without re-registering.
 */
export function registerBicolProtocol(
  maplibre: typeof maplibregl,
  options: BundleTileLoaderOptions = {},
): BundleTileLoader {
  const loader = createBundleTileLoader(options)
  activeLoader = loader

  if (!protocolRegistered) {
    maplibre.addProtocol('bicol', async (params, abortController) => {
      if (abortController.signal.aborted) {
        return { data: new ArrayBuffer(0) }
      }
      const coords = parseTileUrl(params.url)
      if (!coords || !activeLoader) {
        return { data: new ArrayBuffer(0) }
      }
      const data = await activeLoader.loadTile(coords.z, coords.x, coords.y)
      return { data }
    })
    protocolRegistered = true
  }

  return loader
}
