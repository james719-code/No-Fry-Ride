import { TripError } from './api.ts'
import type { RoadGraph } from './roads.ts'
import type { LngLat, Route } from './types.ts'

export interface Router {
  route(from: LngLat, to: LngLat): Route
}

interface SnapCandidate {
  edge: number
  /** If >= 0, snapped directly to this graph node (no edge cut needed). */
  node: number
  segIdx: number
  t: number
  frac: number
  lng: number
  lat: number
  distM: number
}

interface SearchOutcome {
  cost: number
  isDirect: boolean
  directDir: number
  lastDe: number
  partialEndDe: number
}

/** Longitude, latitude and height in metres (0 when heights are not loaded). */
type RoadPoint = [number, number, number]

const FLAG_FWD = 1
const FLAG_BACK = 2
const FLAG_FERRY = 4

const DEG_TO_RAD = Math.PI / 180
const METRES_PER_DEG_LAT = 111195
const INV_1E6 = 1e-6

const MAX_SNAP_M = 5000
const RETRY_RADIUS_M = 500
const SAME_PLACE_M = 20
const MAX_RETRY_CANDIDATES = 16
const ENDPOINT_EPS = 1e-6
const DUP_POINT_EPS_M = 1e-6
const ISOLATED_FERRY_NODE_SNAP_M = 20

function metresBetween(aLng: number, aLat: number, bLng: number, bLat: number): number {
  const cosLat = Math.cos(((aLat + bLat) * 0.5) * DEG_TO_RAD)
  const dx = (bLng - aLng) * METRES_PER_DEG_LAT * cosLat
  const dy = (bLat - aLat) * METRES_PER_DEG_LAT
  return Math.sqrt(dx * dx + dy * dy)
}

function buildComponents(nodeCount: number, edgeFrom: Uint32Array, edgeTo: Uint32Array, edgeFlags: Uint8Array): Int32Array {
  const parent = new Int32Array(nodeCount)
  for (let i = 0; i < nodeCount; i++) parent[i] = i

  const find = (x: number): number => {
    let r = x
    while (parent[r] !== r) r = parent[r]
    while (parent[x] !== r) {
      const next = parent[x]
      parent[x] = r
      x = next
    }
    return r
  }

  for (let e = 0; e < edgeFrom.length; e++) {
    if ((edgeFlags[e] & (FLAG_FWD | FLAG_BACK)) === 0) continue
    const ra = find(edgeFrom[e])
    const rb = find(edgeTo[e])
    if (ra !== rb) parent[ra] = rb
  }

  for (let i = 0; i < nodeCount; i++) {
    parent[i] = find(i)
  }
  return parent
}

export function createRouter(graph: RoadGraph): Router {
  const {
    nodeLng,
    nodeLat,
    edgeFrom,
    edgeTo,
    edgePointStart,
    edgeLength,
    edgeDuration,
    pointLng,
    pointHeight,
    pointLat,
    restrictions,
    edgeFlags,
  } = graph

  const nodeCount = nodeLng.length
  const edgeCount = edgeFrom.length
  const dirEdgeCount = edgeCount * 2

  // 1. Build CSR outgoing directed-edge adjacency per node
  const outCount = new Uint32Array(nodeCount)
  const hasNonFerryRoad = new Uint8Array(nodeCount)
  const hasFerryEdge = new Uint8Array(nodeCount)
  let totalOut = 0

  for (let e = 0; e < edgeCount; e++) {
    const flags = edgeFlags[e]
    const a = edgeFrom[e]
    const b = edgeTo[e]
    const isFerry = (flags & FLAG_FERRY) !== 0
    if (isFerry) {
      hasFerryEdge[a] = 1
      hasFerryEdge[b] = 1
    } else if ((flags & (FLAG_FWD | FLAG_BACK)) !== 0) {
      hasNonFerryRoad[a] = 1
      hasNonFerryRoad[b] = 1
    }
    if ((flags & FLAG_FWD) !== 0) {
      outCount[a]++
      totalOut++
    }
    if ((flags & FLAG_BACK) !== 0) {
      outCount[b]++
      totalOut++
    }
  }

  const outStart = new Uint32Array(nodeCount + 1)
  for (let n = 0; n < nodeCount; n++) {
    outStart[n + 1] = outStart[n] + outCount[n]
  }
  const outDirEdge = new Uint32Array(totalOut)
  const outCursor = new Uint32Array(outStart.subarray(0, nodeCount))

  for (let e = 0; e < edgeCount; e++) {
    const flags = edgeFlags[e]
    if ((flags & FLAG_FWD) !== 0) {
      const a = edgeFrom[e]
      outDirEdge[outCursor[a]++] = e << 1
    }
    if ((flags & FLAG_BACK) !== 0) {
      const b = edgeTo[e]
      outDirEdge[outCursor[b]++] = (e << 1) | 1
    }
  }

  // Isolated ferry-only terminal nodes (occur in synthetic graphs without a road stub at a ferry end)
  const isolatedFerryNodes: number[] = []
  for (let n = 0; n < nodeCount; n++) {
    if (hasFerryEdge[n] && !hasNonFerryRoad[n]) {
      isolatedFerryNodes.push(n)
    }
  }

  // 2. Build turn-restriction lookup keyed by incoming directed edge
  const hasRestrictions = restrictions.length > 0
  const hasBan = new Uint8Array(hasRestrictions ? dirEdgeCount : 0)
  const bannedOutMap = new Map<number, number[]>()

  if (hasRestrictions) {
    const addBan = (de: number, edgeOut: number): void => {
      hasBan[de] = 1
      const list = bannedOutMap.get(de)
      if (list) {
        if (!list.includes(edgeOut)) list.push(edgeOut)
      } else {
        bannedOutMap.set(de, [edgeOut])
      }
    }

    for (let i = 0; i < restrictions.length; i += 3) {
      const edgeIn = restrictions[i]
      const viaNode = restrictions[i + 1]
      const edgeOut = restrictions[i + 2]
      if (edgeTo[edgeIn] === viaNode) addBan(edgeIn << 1, edgeOut)
      if (edgeFrom[edgeIn] === viaNode) addBan((edgeIn << 1) | 1, edgeOut)
    }
  }

  // 3. Precompute bounds, fastest speed for admissible A* heuristic, and weakly connected components
  const components = buildComponents(nodeCount, edgeFrom, edgeTo, edgeFlags)

  let minLat = Infinity
  let maxLat = -Infinity
  let maxSpeedMps = 1

  for (let n = 0; n < nodeCount; n++) {
    const lat = nodeLat[n] * INV_1E6
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }

  const minCosLat =
    nodeCount > 0
      ? Math.min(Math.cos(minLat * DEG_TO_RAD), Math.cos(maxLat * DEG_TO_RAD))
      : 1

  for (let e = 0; e < edgeCount; e++) {
    const durTenths = edgeDuration[e]
    if (durTenths === 0) continue
    const durS = durTenths * 0.1
    const lenM = edgeLength[e] * 0.1
    const a = edgeFrom[e]
    const b = edgeTo[e]
    const chordM = metresBetween(
      nodeLng[a] * INV_1E6,
      nodeLat[a] * INV_1E6,
      nodeLng[b] * INV_1E6,
      nodeLat[b] * INV_1E6,
    )
    const speed = Math.max(lenM, chordM) / durS
    if (speed > maxSpeedMps) maxSpeedMps = speed
  }
  // Tiny margin ensures floating-point rounding never breaks admissibility
  maxSpeedMps *= 1.001

  // 4. Build spatial grid index for non-ferry roads
  let roadMinLng = Infinity
  let roadMaxLng = -Infinity
  let roadMinLat = Infinity
  let roadMaxLat = -Infinity
  let nonFerryCount = 0

  for (let e = 0; e < edgeCount; e++) {
    const flags = edgeFlags[e]
    if ((flags & FLAG_FERRY) !== 0 || (flags & (FLAG_FWD | FLAG_BACK)) === 0) continue
    nonFerryCount++
    const pStart = edgePointStart[e]
    const pEnd = edgePointStart[e + 1]
    for (let p = pStart; p < pEnd; p++) {
      const lng = pointLng[p] * INV_1E6
      const lat = pointLat[p] * INV_1E6
      if (lng < roadMinLng) roadMinLng = lng
      if (lng > roadMaxLng) roadMaxLng = lng
      if (lat < roadMinLat) roadMinLat = lat
      if (lat > roadMaxLat) roadMaxLat = lat
    }
  }

  let cellDeg = 0.01
  let gridW = 0
  let gridH = 0
  let cellMinMetres = 1
  let cellStart = new Uint32Array(0)
  let cellEdges = new Uint32Array(0)

  if (nonFerryCount > 0) {
    const spanLng = Math.max(roadMaxLng - roadMinLng, 1e-4)
    const spanLat = Math.max(roadMaxLat - roadMinLat, 1e-4)
    cellDeg = Math.max(0.01, Math.sqrt((spanLng * spanLat) / 100_000))
    gridW = Math.floor((roadMaxLng - roadMinLng) / cellDeg) + 1
    gridH = Math.floor((roadMaxLat - roadMinLat) / cellDeg) + 1
    const gridMinCos = Math.min(
      Math.cos(roadMinLat * DEG_TO_RAD),
      Math.cos(roadMaxLat * DEG_TO_RAD),
    )
    cellMinMetres = cellDeg * METRES_PER_DEG_LAT * Math.max(gridMinCos, 0.01)

    const totalCells = gridW * gridH
    const cellCount = new Uint32Array(totalCells)

    const edgeMinCx = new Int32Array(edgeCount)
    const edgeMaxCx = new Int32Array(edgeCount)
    const edgeMinCy = new Int32Array(edgeCount)
    const edgeMaxCy = new Int32Array(edgeCount)

    let totalEntries = 0
    for (let e = 0; e < edgeCount; e++) {
      const flags = edgeFlags[e]
      if ((flags & FLAG_FERRY) !== 0 || (flags & (FLAG_FWD | FLAG_BACK)) === 0) {
        edgeMinCx[e] = -1
        continue
      }
      const pStart = edgePointStart[e]
      const pEnd = edgePointStart[e + 1]
      let eMinLng = Infinity
      let eMaxLng = -Infinity
      let eMinLat = Infinity
      let eMaxLat = -Infinity
      for (let p = pStart; p < pEnd; p++) {
        const lng = pointLng[p] * INV_1E6
        const lat = pointLat[p] * INV_1E6
        if (lng < eMinLng) eMinLng = lng
        if (lng > eMaxLng) eMaxLng = lng
        if (lat < eMinLat) eMinLat = lat
        if (lat > eMaxLat) eMaxLat = lat
      }
      const minCx = Math.max(0, Math.min(gridW - 1, Math.floor((eMinLng - roadMinLng) / cellDeg)))
      const maxCx = Math.max(0, Math.min(gridW - 1, Math.floor((eMaxLng - roadMinLng) / cellDeg)))
      const minCy = Math.max(0, Math.min(gridH - 1, Math.floor((eMinLat - roadMinLat) / cellDeg)))
      const maxCy = Math.max(0, Math.min(gridH - 1, Math.floor((eMaxLat - roadMinLat) / cellDeg)))
      edgeMinCx[e] = minCx
      edgeMaxCx[e] = maxCx
      edgeMinCy[e] = minCy
      edgeMaxCy[e] = maxCy

      for (let cy = minCy; cy <= maxCy; cy++) {
        const row = cy * gridW
        for (let cx = minCx; cx <= maxCx; cx++) {
          cellCount[row + cx]++
          totalEntries++
        }
      }
    }

    cellStart = new Uint32Array(totalCells + 1)
    for (let i = 0; i < totalCells; i++) {
      cellStart[i + 1] = cellStart[i] + cellCount[i]
    }
    cellEdges = new Uint32Array(totalEntries)
    const cellCursor = new Uint32Array(cellStart.subarray(0, totalCells))

    for (let e = 0; e < edgeCount; e++) {
      const minCx = edgeMinCx[e]
      if (minCx < 0) continue
      const maxCx = edgeMaxCx[e]
      const minCy = edgeMinCy[e]
      const maxCy = edgeMaxCy[e]
      for (let cy = minCy; cy <= maxCy; cy++) {
        const row = cy * gridW
        for (let cx = minCx; cx <= maxCx; cx++) {
          cellEdges[cellCursor[row + cx]++] = e
        }
      }
    }
  }

  // 5. Reusable scratch buffers (zero reallocation across route() calls)
  const edgeSnapStamp = new Uint32Array(edgeCount)
  let currentSnapStamp = 0

  const gScore = new Float64Array(dirEdgeCount)
  const parentDe = new Int32Array(dirEdgeCount)
  const seenStamp = new Uint32Array(dirEdgeCount)
  const closedStamp = new Uint32Array(dirEdgeCount)
  let currentSearchStamp = 0

  // Binary min-heap storing (f, de) in parallel typed arrays
  let heapCap = Math.min(Math.max(dirEdgeCount, 256), 65536)
  let heapF = new Float64Array(heapCap)
  let heapDe = new Uint32Array(heapCap)
  let heapSize = 0

  const heapPush = (f: number, de: number): void => {
    if (heapSize === heapCap) {
      heapCap *= 2
      const nextF = new Float64Array(heapCap)
      const nextDe = new Uint32Array(heapCap)
      nextF.set(heapF)
      nextDe.set(heapDe)
      heapF = nextF
      heapDe = nextDe
    }
    let i = heapSize++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heapF[p] <= f) break
      heapF[i] = heapF[p]
      heapDe[i] = heapDe[p]
      i = p
    }
    heapF[i] = f
    heapDe[i] = de
  }

  const heapPop = (): number => {
    const topDe = heapDe[0]
    heapSize--
    if (heapSize > 0) {
      const lastF = heapF[heapSize]
      const lastDe = heapDe[heapSize]
      let i = 0
      const half = heapSize >> 1
      while (i < half) {
        let child = (i << 1) + 1
        const right = child + 1
        if (right < heapSize && heapF[right] < heapF[child]) {
          child = right
        }
        if (lastF <= heapF[child]) break
        heapF[i] = heapF[child]
        heapDe[i] = heapDe[child]
        i = child
      }
      heapF[i] = lastF
      heapDe[i] = lastDe
    }
    return topDe
  }

  function projectOntoEdge(e: number, qLng: number, qLat: number, scaleX: number): SnapCandidate {
    const pStart = edgePointStart[e]
    const pEnd = edgePointStart[e + 1]
    const segCount = pEnd - pStart - 1

    let bestDistSq = Infinity
    let bestSeg = 0
    let bestT = 0
    let bestSnapLng = pointLng[pStart] * INV_1E6
    let bestSnapLat = pointLat[pStart] * INV_1E6

    let totalLen = 0
    let distBeforeBest = 0
    let bestSegLen = 0

    let prevLng = pointLng[pStart] * INV_1E6
    let prevLat = pointLat[pStart] * INV_1E6

    for (let s = 0; s < segCount; s++) {
      const nextLng = pointLng[pStart + s + 1] * INV_1E6
      const nextLat = pointLat[pStart + s + 1] * INV_1E6

      const ax = (prevLng - qLng) * scaleX
      const ay = (prevLat - qLat) * METRES_PER_DEG_LAT
      const bx = (nextLng - qLng) * scaleX
      const by = (nextLat - qLat) * METRES_PER_DEG_LAT
      const dx = bx - ax
      const dy = by - ay
      const lenSq = dx * dx + dy * dy
      const segLen = Math.sqrt(lenSq)

      let t = 0
      if (lenSq > 0) {
        t = -(ax * dx + ay * dy) / lenSq
        if (t < 0) t = 0
        else if (t > 1) t = 1
      }

      const cx = ax + t * dx
      const cy = ay + t * dy
      const distSq = cx * cx + cy * cy

      if (distSq < bestDistSq) {
        bestDistSq = distSq
        bestSeg = s
        bestT = t
        bestSnapLng = prevLng + t * (nextLng - prevLng)
        bestSnapLat = prevLat + t * (nextLat - prevLat)
        distBeforeBest = totalLen
        bestSegLen = segLen
      }

      totalLen += segLen
      prevLng = nextLng
      prevLat = nextLat
    }

    const frac = totalLen > 0 ? Math.max(0, Math.min(1, (distBeforeBest + bestT * bestSegLen) / totalLen)) : 0
    let node = -1
    if (frac <= ENDPOINT_EPS) node = edgeFrom[e]
    else if (frac >= 1 - ENDPOINT_EPS) node = edgeTo[e]

    return {
      edge: e,
      node,
      segIdx: bestSeg,
      t: bestT,
      frac,
      lng: bestSnapLng,
      lat: bestSnapLat,
      distM: Math.sqrt(bestDistSq),
    }
  }

  function snapPoint(coord: LngLat): SnapCandidate[] {
    const qLng = coord[0]
    const qLat = coord[1]
    const candidates: SnapCandidate[] = []

    // Allow snapping directly to an isolated ferry terminal node (no non-ferry edges attached)
    // only when queried right at that terminal node.
    for (let i = 0; i < isolatedFerryNodes.length; i++) {
      const n = isolatedFerryNodes[i]
      const nLng = nodeLng[n] * INV_1E6
      const nLat = nodeLat[n] * INV_1E6
      const d = metresBetween(qLng, qLat, nLng, nLat)
      if (d <= ISOLATED_FERRY_NODE_SNAP_M) {
        candidates.push({
          edge: -1,
          node: n,
          segIdx: 0,
          t: 0,
          frac: 0,
          lng: nLng,
          lat: nLat,
          distM: d,
        })
      }
    }

    if (nonFerryCount === 0) {
      if (candidates.length === 0) throw new TripError('outside-bicol')
      candidates.sort((a, b) => a.distM - b.distM)
      return candidates
    }

    // Fast O(1) bounding-box rejection
    const clampedLng = Math.max(roadMinLng, Math.min(roadMaxLng, qLng))
    const clampedLat = Math.max(roadMinLat, Math.min(roadMaxLat, qLat))
    if (metresBetween(qLng, qLat, clampedLng, clampedLat) > MAX_SNAP_M && candidates.length === 0) {
      throw new TripError('outside-bicol')
    }

    currentSnapStamp++
    if (currentSnapStamp === 0xffffffff) {
      edgeSnapStamp.fill(0)
      currentSnapStamp = 1
    }
    const stamp = currentSnapStamp

    const scaleX = METRES_PER_DEG_LAT * Math.cos(qLat * DEG_TO_RAD)
    const qCx = Math.floor((qLng - roadMinLng) / cellDeg)
    const qCy = Math.floor((qLat - roadMinLat) / cellDeg)

    let bestDist = candidates.length > 0 ? candidates[0].distM : Infinity
    let limit = Math.min(MAX_SNAP_M, bestDist + RETRY_RADIUS_M)

    const evalCell = (cx: number, cy: number): void => {
      if (cx < 0 || cx >= gridW || cy < 0 || cy >= gridH) return
      const idx = cy * gridW + cx
      const start = cellStart[idx]
      const end = cellStart[idx + 1]
      for (let i = start; i < end; i++) {
        const e = cellEdges[i]
        if (edgeSnapStamp[e] === stamp) continue
        edgeSnapStamp[e] = stamp
        const cand = projectOntoEdge(e, qLng, qLat, scaleX)
        if (cand.distM <= limit) {
          candidates.push(cand)
          if (cand.distM < bestDist) {
            bestDist = cand.distM
            limit = Math.min(MAX_SNAP_M, bestDist + RETRY_RADIUS_M)
          }
        }
      }
    }

    const maxPossibleRing = Math.ceil(MAX_SNAP_M / cellMinMetres) + 2
    for (let r = 0; r <= maxPossibleRing; r++) {
      if (r > 1 && (r - 1) * cellMinMetres > limit) break

      if (r === 0) {
        evalCell(qCx, qCy)
      } else {
        const minX = qCx - r
        const maxX = qCx + r
        const minY = qCy - r
        const maxY = qCy + r
        for (let cx = minX; cx <= maxX; cx++) {
          evalCell(cx, minY)
          evalCell(cx, maxY)
        }
        for (let cy = minY + 1; cy < maxY; cy++) {
          evalCell(minX, cy)
          evalCell(maxX, cy)
        }
      }
    }

    if (candidates.length === 0 || bestDist > MAX_SNAP_M) {
      throw new TripError('outside-bicol')
    }

    const maxAllowed = Math.min(MAX_SNAP_M, bestDist + RETRY_RADIUS_M)
    const filtered = candidates.filter((c) => c.distM <= maxAllowed)
    filtered.sort((a, b) => a.distM - b.distM || a.edge - b.edge)

    const deduped: SnapCandidate[] = []
    const seenNodes = new Set<number>()
    for (let i = 0; i < filtered.length && deduped.length < MAX_RETRY_CANDIDATES; i++) {
      const cand = filtered[i]
      if (cand.node >= 0) {
        if (seenNodes.has(cand.node)) continue
        seenNodes.add(cand.node)
      }
      deduped.push(cand)
    }
    return deduped
  }

  function componentOf(snap: SnapCandidate): number {
    const n = snap.node >= 0 ? snap.node : edgeFrom[snap.edge]
    return components[n]
  }

  function searchPair(fromSnap: SnapCandidate, toSnap: SnapCandidate): SearchOutcome | null {
    // Both snapped to the exact same graph node
    if (fromSnap.node >= 0 && fromSnap.node === toSnap.node) {
      throw new TripError('same-place')
    }

    const goalLngInt = Math.round(toSnap.lng * 1e6)
    const goalLatInt = Math.round(toSnap.lat * 1e6)
    const hScaleLng = (INV_1E6 * METRES_PER_DEG_LAT * minCosLat) / maxSpeedMps
    const hScaleLat = (INV_1E6 * METRES_PER_DEG_LAT) / maxSpeedMps

    const heuristic = (nodeIdx: number): number => {
      const dx = (nodeLng[nodeIdx] - goalLngInt) * hScaleLng
      const dy = (nodeLat[nodeIdx] - goalLatInt) * hScaleLat
      return Math.sqrt(dx * dx + dy * dy)
    }

    currentSearchStamp++
    if (currentSearchStamp === 0xffffffff) {
      seenStamp.fill(0)
      closedStamp.fill(0)
      currentSearchStamp = 1
    }
    const stamp = currentSearchStamp
    heapSize = 0

    let bestGoalCost = Infinity
    let bestIsDirect = false
    let bestDirectDir = 0
    let bestLastDe = -1
    let bestPartialEndDe = -1

    const toNode = toSnap.node
    const eTo = toSnap.edge
    const targetDeFwd = toNode < 0 && (edgeFlags[eTo] & FLAG_FWD) !== 0 ? eTo << 1 : -1
    const targetDeBack = toNode < 0 && (edgeFlags[eTo] & FLAG_BACK) !== 0 ? (eTo << 1) | 1 : -1
    const toEdgeDurS = toNode < 0 ? edgeDuration[eTo] * 0.1 : 0
    const toFwdCost = toNode < 0 ? toEdgeDurS * toSnap.frac : 0
    const toBackCost = toNode < 0 ? toEdgeDurS * (1 - toSnap.frac) : 0

    // Direct travel along the same edge (partial -> partial)
    if (fromSnap.node < 0 && toNode < 0 && fromSnap.edge === eTo) {
      const e = fromSnap.edge
      const flags = edgeFlags[e]
      const diff = toSnap.frac - fromSnap.frac
      if (Math.abs(diff) * (edgeLength[e] * 0.1) <= DUP_POINT_EPS_M) {
        throw new TripError('same-place')
      }
      if (diff >= 0 && (flags & FLAG_FWD) !== 0) {
        bestGoalCost = diff * edgeDuration[e] * 0.1
        bestIsDirect = true
        bestDirectDir = 0
      } else if (diff <= 0 && (flags & FLAG_BACK) !== 0) {
        bestGoalCost = -diff * edgeDuration[e] * 0.1
        bestIsDirect = true
        bestDirectDir = 1
      }
    }

    const seedDirEdge = (de: number, g: number): void => {
      const e = de >> 1
      const endN = (de & 1) === 0 ? edgeTo[e] : edgeFrom[e]
      if (seenStamp[de] !== stamp || g < gScore[de]) {
        seenStamp[de] = stamp
        gScore[de] = g
        parentDe[de] = -1
        if (toNode >= 0 && endN === toNode && g < bestGoalCost) {
          bestGoalCost = g
          bestIsDirect = false
          bestLastDe = de
          bestPartialEndDe = -1
        }
        const f = g + heuristic(endN)
        if (f < bestGoalCost) {
          heapPush(f, de)
        }
      }
    }

    // Seed initial directed edges
    if (fromSnap.node >= 0) {
      const u = fromSnap.node
      const start = outStart[u]
      const end = outStart[u + 1]
      for (let i = start; i < end; i++) {
        const de = outDirEdge[i]
        if (de === targetDeFwd && toFwdCost < bestGoalCost) {
          bestGoalCost = toFwdCost
          bestIsDirect = false
          bestLastDe = -1
          bestPartialEndDe = targetDeFwd
        } else if (de === targetDeBack && toBackCost < bestGoalCost) {
          bestGoalCost = toBackCost
          bestIsDirect = false
          bestLastDe = -1
          bestPartialEndDe = targetDeBack
        }
        seedDirEdge(de, edgeDuration[de >> 1] * 0.1)
      }
    } else {
      const eFrom = fromSnap.edge
      const flags = edgeFlags[eFrom]
      const durS = edgeDuration[eFrom] * 0.1
      if ((flags & FLAG_FWD) !== 0) {
        seedDirEdge(eFrom << 1, durS * (1 - fromSnap.frac))
      }
      if ((flags & FLAG_BACK) !== 0) {
        seedDirEdge((eFrom << 1) | 1, durS * fromSnap.frac)
      }
    }

    // Main A* loop over directed edges
    while (heapSize > 0) {
      const topF = heapF[0]
      if (topF >= bestGoalCost) break

      const de = heapPop()
      if (closedStamp[de] === stamp) continue
      closedStamp[de] = stamp

      const g = gScore[de]
      const e = de >> 1
      const v = (de & 1) === 0 ? edgeTo[e] : edgeFrom[e]

      if (toNode >= 0 && v === toNode) {
        if (g < bestGoalCost) {
          bestGoalCost = g
          bestIsDirect = false
          bestLastDe = de
          bestPartialEndDe = -1
        }
        continue
      }

      const oStart = outStart[v]
      const oEnd = outStart[v + 1]
      const canUTurn = oEnd - oStart === 1
      const revDe = de ^ 1
      const banned = hasRestrictions && hasBan[de] ? bannedOutMap.get(de) : undefined

      for (let i = oStart; i < oEnd; i++) {
        const nextDe = outDirEdge[i]
        if (nextDe === revDe && !canUTurn) continue

        const nextEdge = nextDe >> 1
        if (banned && banned.includes(nextEdge)) continue

        if (nextDe === targetDeFwd) {
          const goalCost = g + toFwdCost
          if (goalCost < bestGoalCost) {
            bestGoalCost = goalCost
            bestIsDirect = false
            bestLastDe = de
            bestPartialEndDe = targetDeFwd
          }
        } else if (nextDe === targetDeBack) {
          const goalCost = g + toBackCost
          if (goalCost < bestGoalCost) {
            bestGoalCost = goalCost
            bestIsDirect = false
            bestLastDe = de
            bestPartialEndDe = targetDeBack
          }
        }

        const nextG = g + edgeDuration[nextEdge] * 0.1
        if (nextG >= bestGoalCost) continue
        if (seenStamp[nextDe] === stamp && nextG >= gScore[nextDe]) continue

        const nextEndNode = (nextDe & 1) === 0 ? edgeTo[nextEdge] : edgeFrom[nextEdge]
        const nextF = nextG + heuristic(nextEndNode)
        if (nextF >= bestGoalCost) continue

        seenStamp[nextDe] = stamp
        gScore[nextDe] = nextG
        parentDe[nextDe] = de
        heapPush(nextF, nextDe)
      }
    }

    if (!Number.isFinite(bestGoalCost)) return null
    return {
      cost: bestGoalCost,
      isDirect: bestIsDirect,
      directDir: bestDirectDir,
      lastDe: bestLastDe,
      partialEndDe: bestPartialEndDe,
    }
  }

  const roadPoint = (p: number): RoadPoint => [
    pointLng[p] * INV_1E6,
    pointLat[p] * INV_1E6,
    pointHeight ? pointHeight[p] / 10 : 0,
  ]

  /** Height where a trip starts or ends part-way along a segment. */
  const heightNear = (e: number, seg: number, lng: number, lat: number): number => {
    const a = roadPoint(edgePointStart[e] + seg)
    const b = roadPoint(edgePointStart[e] + seg + 1)
    const length = metresBetween(a[0], a[1], b[0], b[1])
    const t = length > 0 ? Math.min(1, metresBetween(a[0], a[1], lng, lat) / length) : 0
    return a[2] + (b[2] - a[2]) * t
  }

  function extractPartialPoints(
    e: number,
    startSeg: number,
    startLng: number,
    startLat: number,
    endSeg: number,
    endLng: number,
    endLat: number,
    reverse: boolean,
  ): RoadPoint[] {
    const pStart = edgePointStart[e]
    const pts: RoadPoint[] = []
    const start: RoadPoint = [startLng, startLat, heightNear(e, startSeg, startLng, startLat)]
    const end: RoadPoint = [endLng, endLat, heightNear(e, endSeg, endLng, endLat)]

    if (!reverse) {
      pts.push(start)
      for (let idx = startSeg + 1; idx <= endSeg; idx++) {
        pts.push(roadPoint(pStart + idx))
      }
      pts.push(end)
    } else {
      // startSeg >= endSeg (travelling from start toward end in reverse order)
      pts.push(start)
      for (let idx = startSeg; idx >= endSeg + 1; idx--) {
        pts.push(roadPoint(pStart + idx))
      }
      pts.push(end)
    }

    return pts
  }

  function extractFullEdgePoints(e: number, reverse: boolean): RoadPoint[] {
    const pStart = edgePointStart[e]
    const pEnd = edgePointStart[e + 1]
    const count = pEnd - pStart
    const pts: RoadPoint[] = new Array(count)
    if (!reverse) {
      for (let i = 0; i < count; i++) {
        pts[i] = roadPoint(pStart + i)
      }
    } else {
      for (let i = 0; i < count; i++) {
        pts[i] = roadPoint(pEnd - 1 - i)
      }
    }
    return pts
  }

  function buildRoute(fromSnap: SnapCandidate, toSnap: SnapCandidate, outcome: SearchOutcome): Route {
    const coords: RoadPoint[] = []
    const durations: number[] = []
    const ferry: boolean[] = []
    let distanceM = 0
    let durationS = 0

    const appendPiece = (rawPts: RoadPoint[], pieceDurS: number, isFerry: boolean): void => {
      if (rawPts.length === 0) return

      // Filter consecutive zero-length duplicate points inside this piece
      const kept: RoadPoint[] = [rawPts[0]]
      const segLens: number[] = []
      let totalLen = 0

      for (let i = 1; i < rawPts.length; i++) {
        const prev = kept[kept.length - 1]
        const cur = rawPts[i]
        const d = metresBetween(prev[0], prev[1], cur[0], cur[1])
        if (d > DUP_POINT_EPS_M) {
          kept.push(cur)
          segLens.push(d)
          totalLen += d
        }
      }

      if (coords.length === 0) {
        coords.push(kept[0])
      } else {
        const last = coords[coords.length - 1]
        const gap = metresBetween(last[0], last[1], kept[0][0], kept[0][1])
        if (gap > DUP_POINT_EPS_M) {
          coords.push(kept[0])
          durations.push(0)
          ferry.push(isFerry)
          distanceM += gap
        }
      }

      for (let i = 0; i < segLens.length; i++) {
        const segLen = segLens[i]
        const segDur = totalLen > 0 ? pieceDurS * (segLen / totalLen) : 0
        coords.push(kept[i + 1])
        durations.push(segDur)
        ferry.push(isFerry)
        distanceM += segLen
        durationS += segDur
      }
    }

    if (outcome.isDirect) {
      const e = fromSnap.edge
      const isFerry = (edgeFlags[e] & FLAG_FERRY) !== 0
      const reverse = outcome.directDir === 1
      const pts = extractPartialPoints(
        e,
        fromSnap.segIdx,
        fromSnap.lng,
        fromSnap.lat,
        toSnap.segIdx,
        toSnap.lng,
        toSnap.lat,
        reverse,
      )
      const pieceDur = edgeDuration[e] * 0.1 * Math.abs(toSnap.frac - fromSnap.frac)
      appendPiece(pts, pieceDur, isFerry)
    } else {
      // Reconstruct directed-edge chain
      const chain: number[] = []
      let cur = outcome.lastDe
      while (cur >= 0) {
        chain.push(cur)
        cur = parentDe[cur]
      }
      chain.reverse()

      for (let i = 0; i < chain.length; i++) {
        const de = chain[i]
        const e = de >> 1
        const reverse = (de & 1) === 1
        const isFerry = (edgeFlags[e] & FLAG_FERRY) !== 0

        if (i === 0 && fromSnap.node < 0) {
          const pStart = edgePointStart[e]
          const pEnd = edgePointStart[e + 1]
          const lastSeg = pEnd - pStart - 2
          const pts = reverse
            ? extractPartialPoints(
                e,
                fromSnap.segIdx,
                fromSnap.lng,
                fromSnap.lat,
                0,
                pointLng[pStart] * INV_1E6,
                pointLat[pStart] * INV_1E6,
                true,
              )
            : extractPartialPoints(
                e,
                fromSnap.segIdx,
                fromSnap.lng,
                fromSnap.lat,
                lastSeg,
                pointLng[pEnd - 1] * INV_1E6,
                pointLat[pEnd - 1] * INV_1E6,
                false,
              )
          const fracLen = reverse ? fromSnap.frac : 1 - fromSnap.frac
          appendPiece(pts, edgeDuration[e] * 0.1 * fracLen, isFerry)
        } else {
          appendPiece(extractFullEdgePoints(e, reverse), edgeDuration[e] * 0.1, isFerry)
        }
      }

      if (outcome.partialEndDe >= 0) {
        const de = outcome.partialEndDe
        const e = de >> 1
        const reverse = (de & 1) === 1
        const isFerry = (edgeFlags[e] & FLAG_FERRY) !== 0
        const pStart = edgePointStart[e]
        const pEnd = edgePointStart[e + 1]
        const lastSeg = pEnd - pStart - 2
        const pts = reverse
          ? extractPartialPoints(
              e,
              lastSeg,
              pointLng[pEnd - 1] * INV_1E6,
              pointLat[pEnd - 1] * INV_1E6,
              toSnap.segIdx,
              toSnap.lng,
              toSnap.lat,
              true,
            )
          : extractPartialPoints(
              e,
              0,
              pointLng[pStart] * INV_1E6,
              pointLat[pStart] * INV_1E6,
              toSnap.segIdx,
              toSnap.lng,
              toSnap.lat,
              false,
            )
        const fracLen = reverse ? 1 - toSnap.frac : toSnap.frac
        appendPiece(pts, edgeDuration[e] * 0.1 * fracLen, isFerry)
      }
    }

    if (coords.length < 2) {
      throw new TripError('same-place')
    }

    const route: Route = {
      coords: coords.map(([lng, lat]): LngLat => [lng, lat]),
      durations,
      ferry,
      distanceM,
      durationS,
    }
    if (pointHeight) route.heights = coords.map((p) => p[2])
    return route
  }

  return {
    route(from: LngLat, to: LngLat): Route {
      const fromCands = snapPoint(from)
      const toCands = snapPoint(to)

      if (metresBetween(from[0], from[1], to[0], to[1]) <= SAME_PLACE_M) {
        throw new TripError('same-place')
      }

      // First try the single nearest road on both ends
      const f0 = fromCands[0]
      const t0 = toCands[0]
      if (componentOf(f0) === componentOf(t0)) {
        const outcome = searchPair(f0, t0)
        if (outcome) return buildRoute(f0, t0, outcome)
      }

      // Retry with next nearest candidate roads within 500 m, ordered by total snap distance
      const pairs: { fi: number; ti: number; dist: number }[] = []
      for (let fi = 0; fi < fromCands.length; fi++) {
        const fc = componentOf(fromCands[fi])
        for (let ti = 0; ti < toCands.length; ti++) {
          if (fi === 0 && ti === 0) continue
          if (fc !== componentOf(toCands[ti])) continue
          pairs.push({ fi, ti, dist: fromCands[fi].distM + toCands[ti].distM })
        }
      }
      pairs.sort((a, b) => a.dist - b.dist)

      for (let i = 0; i < pairs.length; i++) {
        const fc = fromCands[pairs[i].fi]
        const tc = toCands[pairs[i].ti]
        const outcome = searchPair(fc, tc)
        if (outcome) return buildRoute(fc, tc, outcome)
      }

      throw new TripError('no-route')
    },
  }
}
