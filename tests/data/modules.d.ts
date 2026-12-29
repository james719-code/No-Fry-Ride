declare module '*data/lib/geo.mjs' {
  export interface Bounds {
    west: number
    south: number
    east: number
    north: number
  }
  export interface TileCoord {
    z: number
    x: number
    y: number
  }
  export interface RegionIndex {
    bounds: Bounds
    cosLat: number
    containsPoint(lng: number, lat: number): boolean
    findProvince(lng: number, lat: number): string | null
    nearestProvinceWithinKm(lng: number, lat: number, km: number): { name: string; distanceM: number } | null
    isPointWithinKm(lng: number, lat: number, km: number): boolean
    isRectWithinKm(bounds: Bounds, km: number): boolean
    isTileWithinKm(z: number, x: number, y: number, km: number): boolean
  }
  export function distanceMeters(a: [number, number], b: [number, number]): number
  export function polylineLengthMeters(coords: Array<[number, number]>): number
  export function pointInRing(lng: number, lat: number, ring: Array<[number, number]>): boolean
  export function pointInPolygon(lng: number, lat: number, rings: Array<Array<[number, number]>>): boolean
  export function pointInGeometry(lng: number, lat: number, geojson: unknown): boolean
  export function tileBounds(z: number, x: number, y: number): Bounds
  export function lngLatToTile(lng: number, lat: number, z: number): { x: number; y: number }
  export function tilesInBounds(bounds: Bounds, z: number): TileCoord[]
  export function createRegionIndex(geojson: unknown, options?: { cellDeg?: number }): RegionIndex
}

declare module '*data/lib/bundle.mjs' {
  export function bundleNameForTile(z: number, x: number, y: number): string
  export function packBundle(entries: Map<string, Uint8Array> | Iterable<[string, Uint8Array]>): Uint8Array
  export function readBundle(buffer: ArrayBufferLike | Uint8Array): Map<string, Uint8Array>
}

declare module '*data/lib/tiles.mjs' {
  export const LOW_ZOOM_BOUNDS: { west: number; south: number; east: number; north: number }
  export function enumerateBicolTiles(
    regionIndex: {
      bounds: { west: number; south: number; east: number; north: number }
      isTileWithinKm(z: number, x: number, y: number, km: number): boolean
    },
    options?: {
      minZoom?: number
      maxZoom?: number
      bufferKm?: number
      lowZoomBounds?: { west: number; south: number; east: number; north: number }
    },
  ): { tiles: Array<{ z: number; x: number; y: number }>; byBundle: Map<string, Array<{ z: number; x: number; y: number }>> }
  export function sortBundleNames(names: string[]): string[]
  export function runWithConcurrency<T, R>(
    items: T[],
    concurrency: number,
    fn: (item: T, index: number) => Promise<R>,
  ): Promise<R[]>
}

declare module '*data/build-tiles.mjs' {
  export function buildTiles(options: {
    pmtilesUrl: string
    fetchTile?: (z: number, x: number, y: number) => Promise<Uint8Array | null>
    provincesPath?: string
    cacheBaseDir?: string
    outTilesDir?: string
    manifestPath?: string
    minZoom?: number
    maxZoom?: number
    concurrency?: number
  }): Promise<{
    bundleCount: number
    tileCount: number
    totalBytes: number
    largestBundle: { name: string; bytes: number }
    manifest: { version: number; minzoom: number; maxzoom: number; source: string; bundles: string[] }
  }>
}

declare module '*data/lib/terrain.mjs' {
  export function encodePngRgb(width: number, height: number, rgb: Uint8Array): Uint8Array
  export function decodePngRgb(pngBytes: Uint8Array | Buffer): { width: number; height: number; rgb: Uint8Array }
  export function encodeTerrarium(heightMeters: number): [number, number, number]
  export function decodeTerrarium(r: number, g: number, b: number): number
  export function parseGlbTerrain(glbBuffer: Buffer | Uint8Array): {
    lngs: Float64Array
    lats: Float64Array
    heights: Float32Array
    indices: Uint32Array
    extras: {
      origin: [number, number]
      metersPerDegree: number
      metersPerLongitude: number
      detailBounds: { west: number; south: number; east: number; north: number }
    }
  }
  export function removeIsolatedSpikes(
    heights: Float32Array,
    indices: Uint32Array | number[],
    options?: { spikeThreshold?: number; spikeMedianThreshold?: number; lowNeighborSpike?: number },
  ): { heights: Float32Array; removedCount: number }
  export function createTerrainSampler(mesh: {
    lngs: Float64Array | number[]
    lats: Float64Array | number[]
    heights: Float32Array | number[]
    indices: Uint32Array | number[]
  }): {
    sample(lng: number, lat: number): number
    bounds: { west: number; south: number; east: number; north: number }
  }
  export function renderTerrainTile(
    sampler: { sample(lng: number, lat: number): number },
    z: number,
    x: number,
    y: number,
    tileSize?: number,
  ): { png: Uint8Array; rgb: Uint8Array; maxHeight: number; maxLng: number; maxLat: number }
}

declare module '*data/lib/overpass.mjs' {
  export const OVERPASS_URL: string
  export const USER_AGENT: string
  export const BICOL_BOUNDS: { south: number; west: number; north: number; east: number }
  export function splitBounds(
    bounds?: { south: number; west: number; north: number; east: number },
    cols?: number,
    rows?: number,
  ): Array<{ index: number; south: number; west: number; north: number; east: number }>
  export function formatOverpassBbox(box: { south: number; west: number; north: number; east: number }): string
  export function deduplicateOverpassElements(responses: Array<{ elements?: unknown[] }>): unknown[]
}

declare module '*data/lib/roads.mjs' {
  export const FLAG_FWD: number
  export const FLAG_BACK: number
  export const FLAG_BOTH: number
  export const FLAG_FERRY: number
  export interface BuiltRoadGraph {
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
  }
  export function isAccessBlocked(tags: Record<string, string>): boolean
  export function classifyWay(tags: Record<string, string> | undefined): 'road' | 'ferry' | null
  export function computeWayFlags(tags: Record<string, string>, isFerry?: boolean): number
  export function parseMaxspeedKmh(raw: string | undefined): number | null
  export function computeRoadSpeedKmh(tags: Record<string, string>, density?: number): number
  export function parseDurationSeconds(raw: string | undefined): number | null
  export function buildRoadGraph(
    elements: unknown[],
    options?: {
      regionIndex?: { isPointWithinKm(lng: number, lat: number, km: number): boolean } | null
      roadBufferKm?: number
      ferryBufferKm?: number
      ferryJoinMeters?: number
      minComponentNodes?: number
    },
  ): {
    graph: BuiltRoadGraph
    stats: {
      nodes: number
      edges: number
      points: number
      restrictions: number
      ferriesJoined: number
      droppedComponents: number
    }
  }
  export function encodeRoads(graph: BuiltRoadGraph): ArrayBuffer
  export function parseRoads(buffer: ArrayBufferLike | Uint8Array): BuiltRoadGraph
}

declare module '*data/lib/places.mjs' {
  export const PROVINCE_BY_CODE: Record<string, string>
  export function classifyOsmPlace(tags: Record<string, string> | undefined): { kind: string; rank: number } | null
  export function buildBaseTowns(
    sourcePlaces: unknown[],
    sourceMunicipalities: unknown[],
  ): Array<{ id: string; name: string; kind: string; province: string; lng: number; lat: number; population: number; rank: number }>
  export function buildPlacesList(input: {
    sourcePlaces: unknown[]
    sourceMunicipalities: unknown[]
    osmElements: unknown[]
    regionIndex: {
      findProvince(lng: number, lat: number): string | null
      nearestProvinceWithinKm(lng: number, lat: number, km: number): { name: string; distanceM: number } | null
    }
    maxBytes?: number
    dedupMeters?: number
  }): Array<[string, string, string, number, number, number]>
}

declare module '*data/lib/dem.mjs' {
  interface Heights {
    sample(lng: number, lat: number): number
  }
  export const BICOL_DEM: { west: number; east: number; south: number; north: number }
  export function demFileName(lat: number, lng: number): string
  export function decodeDem(bytes: Uint8Array): Float32Array
  export function openDem(dir: string): Heights & {
    covers(lng: number, lat: number): boolean
    nearest(lng: number, lat: number): number
  }
  export function createDemTileSampler(dir: string, outside: Heights): Heights
}
