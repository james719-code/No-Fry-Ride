const EARTH_RADIUS_M = 6371008.8
const DEG_TO_RAD = Math.PI / 180
const RAD_TO_DEG = 180 / Math.PI
const METERS_PER_DEG_LAT = EARTH_RADIUS_M * DEG_TO_RAD

/**
 * Great-circle distance in metres between two [lng, lat] points (Haversine).
 * @param {[number, number]} a
 * @param {[number, number]} b
 * @returns {number}
 */
export function distanceMeters(a, b) {
  const dLat = (b[1] - a[1]) * DEG_TO_RAD
  const dLng = (b[0] - a[0]) * DEG_TO_RAD
  const lat1 = a[1] * DEG_TO_RAD
  const lat2 = b[1] * DEG_TO_RAD
  const sinDLat = Math.sin(dLat / 2)
  const sinDLng = Math.sin(dLng / 2)
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * Total length in metres of a polyline [[lng, lat], ...].
 * @param {Array<[number, number]>} coords
 * @returns {number}
 */
export function polylineLengthMeters(coords) {
  let total = 0
  for (let i = 1; i < coords.length; i++) {
    total += distanceMeters(coords[i - 1], coords[i])
  }
  return total
}

/**
 * Ray-casting test for whether [lng, lat] lies inside a linear ring.
 * @param {number} lng
 * @param {number} lat
 * @param {Array<[number, number]>} ring
 * @returns {boolean}
 */
export function pointInRing(lng, lat, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    const intersects = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

/**
 * Point-in-polygon with holes: polygon is [outerRing, hole1, hole2, ...].
 * @param {number} lng
 * @param {number} lat
 * @param {Array<Array<[number, number]>>} rings
 * @returns {boolean}
 */
export function pointInPolygon(lng, lat, rings) {
  if (!rings || rings.length === 0) return false
  if (!pointInRing(lng, lat, rings[0])) return false
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lng, lat, rings[i])) return false
  }
  return true
}

/**
 * Point in GeoJSON Polygon, MultiPolygon, Feature, or FeatureCollection.
 * @param {number} lng
 * @param {number} lat
 * @param {object} geojson
 * @returns {boolean}
 */
export function pointInGeometry(lng, lat, geojson) {
  if (!geojson) return false
  if (geojson.type === 'FeatureCollection') {
    for (const f of geojson.features) {
      if (pointInGeometry(lng, lat, f.geometry)) return true
    }
    return false
  }
  if (geojson.type === 'Feature') {
    return pointInGeometry(lng, lat, geojson.geometry)
  }
  if (geojson.type === 'Polygon') {
    return pointInPolygon(lng, lat, geojson.coordinates)
  }
  if (geojson.type === 'MultiPolygon') {
    for (const poly of geojson.coordinates) {
      if (pointInPolygon(lng, lat, poly)) return true
    }
    return false
  }
  return false
}

/**
 * Web Mercator XYZ tile bounds in WGS84 degrees.
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @returns {{ west: number, south: number, east: number, north: number }}
 */
export function tileBounds(z, x, y) {
  const n = 2 ** z
  const west = (x / n) * 360 - 180
  const east = ((x + 1) / n) * 360 - 180
  const north = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * RAD_TO_DEG
  const south = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * RAD_TO_DEG
  return { west, south, east, north }
}

/**
 * Convert [lng, lat] to XYZ tile coordinates at zoom z.
 * @param {number} lng
 * @param {number} lat
 * @param {number} z
 * @returns {{ x: number, y: number }}
 */
export function lngLatToTile(lng, lat, z) {
  const n = 2 ** z
  const x = Math.max(0, Math.min(n - 1, Math.floor(((lng + 180) / 360) * n)))
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat))
  const latRad = clampedLat * DEG_TO_RAD
  const y = Math.max(
    0,
    Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)),
  )
  return { x, y }
}

/**
 * Enumerate all XYZ tiles at zoom z overlapping a bounding box.
 * @param {{ west: number, south: number, east: number, north: number }} bounds
 * @param {number} z
 * @returns {Array<{ z: number, x: number, y: number }>}
 */
export function tilesInBounds(bounds, z) {
  const eps = 1e-12
  const nw = lngLatToTile(bounds.west, bounds.north, z)
  const se = lngLatToTile(bounds.east - eps, bounds.south + eps, z)
  const minX = Math.min(nw.x, se.x)
  const maxX = Math.max(nw.x, se.x)
  const minY = Math.min(nw.y, se.y)
  const maxY = Math.max(nw.y, se.y)
  const tiles = []
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      tiles.push({ z, x, y })
    }
  }
  return tiles
}

/**
 * Minimum squared distance in metres^2 from point (px, py) to segment (ax, ay)-(bx, by),
 * using local equirectangular scaling at cosLat.
 */
function pointToSegmentDistSqMeters(px, py, ax, ay, bx, by, mPerLng) {
  const mx = (bx - ax) * mPerLng
  const my = (by - ay) * METERS_PER_DEG_LAT
  const dx = (px - ax) * mPerLng
  const dy = (py - ay) * METERS_PER_DEG_LAT
  const lenSq = mx * mx + my * my
  let t = 0
  if (lenSq > 0) {
    t = (dx * mx + dy * my) / lenSq
    if (t < 0) t = 0
    else if (t > 1) t = 1
  }
  const rx = dx - t * mx
  const ry = dy - t * my
  return rx * rx + ry * ry
}

/**
 * Check if segment (ax, ay)-(bx, by) intersects axis-aligned rectangle [west, east] x [south, north].
 */
function segmentIntersectsRect(ax, ay, bx, by, west, south, east, north) {
  if (Math.max(ax, bx) < west || Math.min(ax, bx) > east) return false
  if (Math.max(ay, by) < south || Math.min(ay, by) > north) return false
  if (ax >= west && ax <= east && ay >= south && ay <= north) return true
  if (bx >= west && bx <= east && by >= south && by <= north) return true

  // Liang-Barsky clipping
  const dx = bx - ax
  const dy = by - ay
  let t0 = 0
  let t1 = 1
  const checks = [
    [-dx, ax - west],
    [dx, east - ax],
    [-dy, ay - south],
    [dy, north - ay],
  ]
  for (let i = 0; i < 4; i++) {
    const p = checks[i][0]
    const q = checks[i][1]
    if (p === 0) {
      if (q < 0) return false
    } else {
      const r = q / p
      if (p < 0) {
        if (r > t1) return false
        if (r > t0) t0 = r
      } else {
        if (r < t0) return false
        if (r < t1) t1 = r
      }
    }
  }
  return t0 <= t1
}

/**
 * Minimum distance squared in metres^2 between segment (ax, ay)-(bx, by)
 * and rectangle [west, east] x [south, north].
 */
function segmentToRectDistSqMeters(ax, ay, bx, by, west, south, east, north, mPerLng) {
  if (segmentIntersectsRect(ax, ay, bx, by, west, south, east, north)) return 0

  // Distance from endpoints to rectangle
  const clampAx = ax < west ? west : ax > east ? east : ax
  const clampAy = ay < south ? south : ay > north ? north : ay
  const dA =
    ((ax - clampAx) * mPerLng) ** 2 + ((ay - clampAy) * METERS_PER_DEG_LAT) ** 2

  const clampBx = bx < west ? west : bx > east ? east : bx
  const clampBy = by < south ? south : by > north ? north : by
  const dB =
    ((bx - clampBx) * mPerLng) ** 2 + ((by - clampBy) * METERS_PER_DEG_LAT) ** 2

  let best = dA < dB ? dA : dB

  // Distance from the 4 rectangle corners to the segment
  const c1 = pointToSegmentDistSqMeters(west, south, ax, ay, bx, by, mPerLng)
  if (c1 < best) best = c1
  const c2 = pointToSegmentDistSqMeters(east, south, ax, ay, bx, by, mPerLng)
  if (c2 < best) best = c2
  const c3 = pointToSegmentDistSqMeters(west, north, ax, ay, bx, by, mPerLng)
  if (c3 < best) best = c3
  const c4 = pointToSegmentDistSqMeters(east, north, ax, ay, bx, by, mPerLng)
  if (c4 < best) best = c4

  return best
}

function extractPolygons(geojson) {
  const polygons = []
  const addGeom = (geom, name) => {
    if (!geom) return
    if (geom.type === 'Polygon') {
      polygons.push({ name, rings: geom.coordinates })
    } else if (geom.type === 'MultiPolygon') {
      for (const rings of geom.coordinates) {
        polygons.push({ name, rings })
      }
    }
  }
  if (geojson.type === 'FeatureCollection') {
    for (const f of geojson.features) {
      addGeom(f.geometry, f.properties?.name ?? null)
    }
  } else if (geojson.type === 'Feature') {
    addGeom(geojson.geometry, geojson.properties?.name ?? null)
  } else {
    addGeom(geojson, null)
  }
  return polygons
}

/**
 * Precomputed spatial index over a GeoJSON region (Polygon, MultiPolygon, Feature, or FeatureCollection).
 * Supports fast point-in-region, province lookup, isPointWithinKm, and isTileWithinKm for 60,000+ queries.
 *
 * @param {object} geojson
 * @param {{ cellDeg?: number }} [options]
 */
export function createRegionIndex(geojson, options = {}) {
  const cellDeg = options.cellDeg ?? 0.04
  const rawPolys = extractPolygons(geojson)

  let regionMinLng = Infinity
  let regionMinLat = Infinity
  let regionMaxLng = -Infinity
  let regionMaxLat = -Infinity

  const polygons = []
  const segAx = []
  const segAy = []
  const segBx = []
  const segBy = []
  const segPoly = []

  for (let pIdx = 0; pIdx < rawPolys.length; pIdx++) {
    const { name, rings } = rawPolys[pIdx]
    let minLng = Infinity
    let minLat = Infinity
    let maxLng = -Infinity
    let maxLat = -Infinity
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const lng = ring[i][0]
        const lat = ring[i][1]
        if (lng < minLng) minLng = lng
        if (lng > maxLng) maxLng = lng
        if (lat < minLat) minLat = lat
        if (lat > maxLat) maxLat = lat
      }
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        if (a[0] === b[0] && a[1] === b[1]) continue
        segAx.push(a[0])
        segAy.push(a[1])
        segBx.push(b[0])
        segBy.push(b[1])
        segPoly.push(pIdx)
      }
    }
    if (minLng < regionMinLng) regionMinLng = minLng
    if (maxLng > regionMaxLng) regionMaxLng = maxLng
    if (minLat < regionMinLat) regionMinLat = minLat
    if (maxLat > regionMaxLat) regionMaxLat = maxLat
    polygons.push({ name, rings, minLng, minLat, maxLng, maxLat })
  }

  const midLat = Number.isFinite(regionMinLat) ? (regionMinLat + regionMaxLat) / 2 : 0
  const regionCosLat = Math.cos(midLat * DEG_TO_RAD)

  const gridOriginLng = Number.isFinite(regionMinLng) ? Math.floor(regionMinLng / cellDeg) * cellDeg : 0
  const gridOriginLat = Number.isFinite(regionMinLat) ? Math.floor(regionMinLat / cellDeg) * cellDeg : 0
  const gridW = Number.isFinite(regionMaxLng) ? Math.max(1, Math.ceil((regionMaxLng - gridOriginLng) / cellDeg) + 1) : 1
  const gridH = Number.isFinite(regionMaxLat) ? Math.max(1, Math.ceil((regionMaxLat - gridOriginLat) / cellDeg) + 1) : 1

  const polyGrid = new Array(gridW * gridH)
  const segGrid = new Array(gridW * gridH)

  const clampX = (c) => (c < 0 ? 0 : c >= gridW ? gridW - 1 : c)
  const clampY = (c) => (c < 0 ? 0 : c >= gridH ? gridH - 1 : c)

  for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
    const p = polygons[pIdx]
    const x0 = clampX(Math.floor((p.minLng - gridOriginLng) / cellDeg))
    const x1 = clampX(Math.floor((p.maxLng - gridOriginLng) / cellDeg))
    const y0 = clampY(Math.floor((p.minLat - gridOriginLat) / cellDeg))
    const y1 = clampY(Math.floor((p.maxLat - gridOriginLat) / cellDeg))
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW
      for (let gx = x0; gx <= x1; gx++) {
        const idx = row + gx
        if (!polyGrid[idx]) polyGrid[idx] = [pIdx]
        else polyGrid[idx].push(pIdx)
      }
    }
  }

  const numSegs = segAx.length
  const segAxF = Float64Array.from(segAx)
  const segAyF = Float64Array.from(segAy)
  const segBxF = Float64Array.from(segBx)
  const segByF = Float64Array.from(segBy)
  const segPolyI = Int32Array.from(segPoly)

  for (let s = 0; s < numSegs; s++) {
    const minX = Math.min(segAxF[s], segBxF[s])
    const maxX = Math.max(segAxF[s], segBxF[s])
    const minY = Math.min(segAyF[s], segByF[s])
    const maxY = Math.max(segAyF[s], segByF[s])
    const x0 = clampX(Math.floor((minX - gridOriginLng) / cellDeg))
    const x1 = clampX(Math.floor((maxX - gridOriginLng) / cellDeg))
    const y0 = clampY(Math.floor((minY - gridOriginLat) / cellDeg))
    const y1 = clampY(Math.floor((maxY - gridOriginLat) / cellDeg))
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW
      for (let gx = x0; gx <= x1; gx++) {
        const idx = row + gx
        if (!segGrid[idx]) segGrid[idx] = [s]
        else segGrid[idx].push(s)
      }
    }
  }

  // Precompute cell interior flags:
  // 0 = unknown/mixed, 1 = wholly inside a single polygon (no segments cross cell & center is inside)
  const cellState = new Uint8Array(gridW * gridH)
  const cellPolyName = new Array(gridW * gridH).fill(null)
  for (let gy = 0; gy < gridH; gy++) {
    const row = gy * gridW
    const cy = gridOriginLat + (gy + 0.5) * cellDeg
    for (let gx = 0; gx < gridW; gx++) {
      const idx = row + gx
      if (segGrid[idx] && segGrid[idx].length > 0) continue
      const candidates = polyGrid[idx]
      if (!candidates) continue
      const cx = gridOriginLng + (gx + 0.5) * cellDeg
      for (let k = 0; k < candidates.length; k++) {
        const p = polygons[candidates[k]]
        if (cx >= p.minLng && cx <= p.maxLng && cy >= p.minLat && cy <= p.maxLat && pointInPolygon(cx, cy, p.rings)) {
          cellState[idx] = 1
          cellPolyName[idx] = p.name
          break
        }
      }
    }
  }

  // Stamp array to avoid checking the same segment twice in a query
  const segStamp = new Int32Array(numSegs)
  let currentStamp = 0

  function findPolygonAt(lng, lat) {
    if (lng < regionMinLng || lng > regionMaxLng || lat < regionMinLat || lat > regionMaxLat) return null
    const gx = Math.floor((lng - gridOriginLng) / cellDeg)
    const gy = Math.floor((lat - gridOriginLat) / cellDeg)
    if (gx < 0 || gx >= gridW || gy < 0 || gy >= gridH) return null
    const cellIdx = gy * gridW + gx
    if (cellState[cellIdx] === 1) return { inside: true, name: cellPolyName[cellIdx] }
    const candidates = polyGrid[cellIdx]
    if (!candidates) return null
    for (let k = 0; k < candidates.length; k++) {
      const p = polygons[candidates[k]]
      if (lng < p.minLng || lng > p.maxLng || lat < p.minLat || lat > p.maxLat) continue
      if (pointInPolygon(lng, lat, p.rings)) return { inside: true, name: p.name }
    }
    return null
  }

  function findProvince(lng, lat) {
    const hit = findPolygonAt(lng, lat)
    return hit ? hit.name : null
  }

  function containsPoint(lng, lat) {
    return findPolygonAt(lng, lat) !== null
  }

  function nearestProvinceWithinKm(lng, lat, km) {
    const inside = findProvince(lng, lat)
    if (inside !== null) return { name: inside, distanceM: 0 }

    const maxM = km * 1000
    const dLat = (maxM / METERS_PER_DEG_LAT) * 1.05
    const cosLat = Math.max(0.05, Math.cos(lat * DEG_TO_RAD))
    const mPerLng = METERS_PER_DEG_LAT * cosLat
    const dLng = (maxM / mPerLng) * 1.05

    if (
      lng < regionMinLng - dLng ||
      lng > regionMaxLng + dLng ||
      lat < regionMinLat - dLat ||
      lat > regionMaxLat + dLat
    ) {
      return null
    }

    const x0 = clampX(Math.floor((lng - dLng - gridOriginLng) / cellDeg))
    const x1 = clampX(Math.floor((lng + dLng - gridOriginLng) / cellDeg))
    const y0 = clampY(Math.floor((lat - dLat - gridOriginLat) / cellDeg))
    const y1 = clampY(Math.floor((lat + dLat - gridOriginLat) / cellDeg))

    const maxMSq = maxM * maxM
    let bestSq = maxMSq
    let bestPoly = -1
    currentStamp++

    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW
      for (let gx = x0; gx <= x1; gx++) {
        const segs = segGrid[row + gx]
        if (!segs) continue
        for (let k = 0; k < segs.length; k++) {
          const s = segs[k]
          if (segStamp[s] === currentStamp) continue
          segStamp[s] = currentStamp
          const dSq = pointToSegmentDistSqMeters(lng, lat, segAxF[s], segAyF[s], segBxF[s], segByF[s], mPerLng)
          if (dSq <= bestSq) {
            bestSq = dSq
            bestPoly = segPolyI[s]
          }
        }
      }
    }

    if (bestPoly === -1) return null
    return { name: polygons[bestPoly].name, distanceM: Math.sqrt(bestSq) }
  }

  function isPointWithinKm(lng, lat, km) {
    if (containsPoint(lng, lat)) return true
    if (km <= 0) return false

    const maxM = km * 1000
    const dLat = (maxM / METERS_PER_DEG_LAT) * 1.05
    const cosLat = Math.max(0.05, Math.cos(lat * DEG_TO_RAD))
    const mPerLng = METERS_PER_DEG_LAT * cosLat
    const dLng = (maxM / mPerLng) * 1.05

    if (
      lng < regionMinLng - dLng ||
      lng > regionMaxLng + dLng ||
      lat < regionMinLat - dLat ||
      lat > regionMaxLat + dLat
    ) {
      return false
    }

    const x0 = clampX(Math.floor((lng - dLng - gridOriginLng) / cellDeg))
    const x1 = clampX(Math.floor((lng + dLng - gridOriginLng) / cellDeg))
    const y0 = clampY(Math.floor((lat - dLat - gridOriginLat) / cellDeg))
    const y1 = clampY(Math.floor((lat + dLat - gridOriginLat) / cellDeg))

    const maxMSq = maxM * maxM
    currentStamp++

    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW
      for (let gx = x0; gx <= x1; gx++) {
        const segs = segGrid[row + gx]
        if (!segs) continue
        for (let k = 0; k < segs.length; k++) {
          const s = segs[k]
          if (segStamp[s] === currentStamp) continue
          segStamp[s] = currentStamp
          const dSq = pointToSegmentDistSqMeters(lng, lat, segAxF[s], segAyF[s], segBxF[s], segByF[s], mPerLng)
          if (dSq <= maxMSq) return true
        }
      }
    }
    return false
  }

  function isRectWithinKm(bounds, km) {
    const { west, south, east, north } = bounds
    const maxM = Math.max(0, km) * 1000
    const refLat = Math.max(-85, Math.min(85, (south + north) / 2))
    const cosLat = Math.max(0.05, Math.cos(refLat * DEG_TO_RAD))
    const mPerLng = METERS_PER_DEG_LAT * cosLat
    const dLat = (maxM / METERS_PER_DEG_LAT) * 1.05
    const dLng = (maxM / mPerLng) * 1.05

    // Quick bounding-box rejection
    if (
      east < regionMinLng - dLng ||
      west > regionMaxLng + dLng ||
      north < regionMinLat - dLat ||
      south > regionMaxLat + dLat
    ) {
      return false
    }

    // Fast path: center or corners inside the region
    const midLng = (west + east) / 2
    if (
      containsPoint(midLng, refLat) ||
      containsPoint(west, south) ||
      containsPoint(east, south) ||
      containsPoint(west, north) ||
      containsPoint(east, north)
    ) {
      return true
    }

    // Check boundary segments in cells intersecting the expanded rectangle
    const x0 = clampX(Math.floor((west - dLng - gridOriginLng) / cellDeg))
    const x1 = clampX(Math.floor((east + dLng - gridOriginLng) / cellDeg))
    const y0 = clampY(Math.floor((south - dLat - gridOriginLat) / cellDeg))
    const y1 = clampY(Math.floor((north + dLat - gridOriginLat) / cellDeg))

    const maxMSq = maxM * maxM
    currentStamp++

    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW
      for (let gx = x0; gx <= x1; gx++) {
        const segs = segGrid[row + gx]
        if (!segs) continue
        for (let k = 0; k < segs.length; k++) {
          const s = segs[k]
          if (segStamp[s] === currentStamp) continue
          segStamp[s] = currentStamp
          if (segmentToRectDistSqMeters(segAxF[s], segAyF[s], segBxF[s], segByF[s], west, south, east, north, mPerLng) <= maxMSq) {
            return true
          }
        }
      }
    }
    return false
  }

  function isTileWithinKm(z, x, y, km) {
    return isRectWithinKm(tileBounds(z, x, y), km)
  }

  return {
    bounds: { west: regionMinLng, south: regionMinLat, east: regionMaxLng, north: regionMaxLat },
    cosLat: regionCosLat,
    containsPoint,
    findProvince,
    nearestProvinceWithinKm,
    isPointWithinKm,
    isRectWithinKm,
    isTileWithinKm,
  }
}
