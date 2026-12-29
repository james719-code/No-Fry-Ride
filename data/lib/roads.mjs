import { distanceMeters, polylineLengthMeters } from './geo.mjs'
import { createStreetDensity } from './streets.mjs'

export const FLAG_FWD = 1
export const FLAG_BACK = 2
export const FLAG_BOTH = 3
export const FLAG_FERRY = 4

/** Kilometres of street per square kilometre at which each speed below applies: open country to town centre. */
const DENSITY_STEPS = [1, 3, 5.5, 9, 13]

/**
 * Car speeds in km/h, slowing down and short stops included, from open country to town centre.
 * Trunk to tertiary come from 4,300 km of GPS recordings in Bicol (data/speeds/measure.mjs).
 * Unclassified and residential rest on few recordings; the other types are assumed.
 */
const SPEED_KMH = {
  motorway: [80, 80, 80, 80, 80],
  trunk: [58, 57, 51, 45, 38],
  primary: [43, 43, 36, 34, 25],
  secondary: [40, 36, 30, 25, 25],
  tertiary: [31, 27, 24, 24, 23],
  unclassified: [20, 18, 16, 15, 15],
  residential: [15, 14, 13, 12, 12],
  living_street: [12, 12, 12, 12, 12],
  service: [12, 12, 12, 12, 12],
  track: [12, 12, 12, 12, 12],
  motorway_link: [35, 35, 35, 35, 30],
  trunk_link: [35, 35, 32, 30, 25],
  primary_link: [35, 35, 32, 30, 25],
  secondary_link: [30, 30, 28, 25, 23],
  tertiary_link: [28, 26, 24, 24, 23],
}

const ALLOWED_HIGHWAYS = new Set(Object.keys(SPEED_KMH))

const DISALLOWED_SERVICE = new Set(['parking_aisle', 'driveway'])
const ALLOWED_TRACKTYPE = new Set(['grade1', 'grade2'])
const DISALLOWED_ACCESS = new Set(['no', 'private'])

const UNPAVED_SURFACES = new Set([
  'unpaved',
  'compacted',
  'fine_gravel',
  'gravel',
  'rock',
  'pebblestone',
  'ground',
  'dirt',
  'earth',
  'grass',
  'grass_paver',
  'mud',
  'sand',
  'woodchips',
  'clay',
  'laterite',
])

const DEFAULT_FERRY_KMH = 20

function normTag(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

/**
 * Determine whether an OSM way's tags are blocked by access restrictions.
 * @param {Record<string, string>} tags
 */
export function isAccessBlocked(tags) {
  return (
    DISALLOWED_ACCESS.has(normTag(tags.access)) ||
    DISALLOWED_ACCESS.has(normTag(tags.vehicle)) ||
    DISALLOWED_ACCESS.has(normTag(tags.motor_vehicle))
  )
}

/**
 * Classify an OSM way's tags as `'road'`, `'ferry'`, or `null` (drop).
 * @param {Record<string, string> | undefined} tags
 * @returns {'road' | 'ferry' | null}
 */
export function classifyWay(tags) {
  if (!tags) return null
  if (isAccessBlocked(tags)) return null

  if (normTag(tags.route) === 'ferry') {
    return 'ferry'
  }

  const hw = normTag(tags.highway)
  if (!ALLOWED_HIGHWAYS.has(hw)) return null

  if (hw === 'service' && DISALLOWED_SERVICE.has(normTag(tags.service))) {
    return null
  }
  if (hw === 'track' && !ALLOWED_TRACKTYPE.has(normTag(tags.tracktype))) {
    return null
  }
  return 'road'
}

/**
 * Compute bitfield flags (`FLAG_FWD`, `FLAG_BACK`, `FLAG_FERRY`) for a way.
 * - `oneway=yes/1/true` -> forward only (bit 0)
 * - `oneway=-1` -> reverse only (bit 1)
 * - `oneway=no/0/false` -> both directions (bits 0 and 1)
 * - `junction=roundabout` or `highway=motorway` -> forward only by default
 * - ferries include `FLAG_FERRY` (bit 2)
 *
 * @param {Record<string, string>} tags
 * @param {boolean} [isFerry=false]
 * @returns {number}
 */
export function computeWayFlags(tags, isFerry = false) {
  const oneway = normTag(tags?.oneway)
  let dir = FLAG_BOTH

  if (oneway === 'yes' || oneway === '1' || oneway === 'true') {
    dir = FLAG_FWD
  } else if (oneway === '-1' || oneway === 'reverse') {
    dir = FLAG_BACK
  } else if (oneway === 'no' || oneway === '0' || oneway === 'false') {
    dir = FLAG_BOTH
  } else if (!isFerry && (normTag(tags?.junction) === 'roundabout' || normTag(tags?.highway) === 'motorway')) {
    dir = FLAG_FWD
  }

  return isFerry ? dir | FLAG_FERRY : dir
}

/**
 * Parse an OSM `maxspeed` tag into km/h, or `null` if non-numeric.
 * @param {string | undefined} raw
 * @returns {number | null}
 */
export function parseMaxspeedKmh(raw) {
  if (typeof raw !== 'string') return null
  const s = raw.trim().toLowerCase()
  const match = s.match(/^(\d+(?:\.\d+)?)\s*(km\/h|kph|kmh|mph)?$/)
  if (!match) return null
  const val = Number(match[1])
  if (!Number.isFinite(val) || val <= 0) return null
  return match[2] === 'mph' ? val * 1.609344 : val
}

/**
 * Real-life car speed in km/h on a road way, given how built-up the place is.
 * @param {Record<string, string>} tags
 * @param {number} [density] kilometres of street per square kilometre, see `createStreetDensity`
 * @returns {number}
 */
export function computeRoadSpeedKmh(tags, density = 0) {
  const speeds = SPEED_KMH[normTag(tags?.highway)] ?? SPEED_KMH.residential
  let next = DENSITY_STEPS.findIndex((step) => density <= step)
  if (next < 0) next = DENSITY_STEPS.length - 1
  const last = Math.max(0, next - 1)
  const span = DENSITY_STEPS[next] - DENSITY_STEPS[last]
  const share = span > 0 ? Math.min(1, (density - DENSITY_STEPS[last]) / span) : 0
  let speed = speeds[last] + (speeds[next] - speeds[last]) * share

  // A posted limit only ever slows people down: roads signed 60 are driven at about 47
  const maxspeed = parseMaxspeedKmh(tags?.maxspeed)
  if (maxspeed !== null) speed = Math.min(speed, maxspeed * 0.85)

  if (UNPAVED_SURFACES.has(normTag(tags?.surface))) {
    speed *= 0.6
  }

  return Math.max(1, speed)
}

/**
 * Parse an OSM ferry `duration` tag (`HH:MM`, `HH:MM:SS`, `MM`, `MM min`, or ISO `PT1H30M`) into seconds.
 * @param {string | undefined} raw
 * @returns {number | null}
 */
export function parseDurationSeconds(raw) {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s) return null

  // HH:MM:SS
  let m = s.match(/^(\d+):(\d{1,2}):(\d{1,2})$/)
  if (m) {
    const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
    return secs > 0 ? secs : null
  }

  // HH:MM
  m = s.match(/^(\d+):(\d{1,2})$/)
  if (m) {
    const secs = Number(m[1]) * 3600 + Number(m[2]) * 60
    return secs > 0 ? secs : null
  }

  // ISO 8601 duration PT1H30M15S
  m = s.match(/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i)
  if (m && (m[1] || m[2] || m[3])) {
    const secs =
      (m[1] ? Number(m[1]) * 3600 : 0) +
      (m[2] ? Number(m[2]) * 60 : 0) +
      (m[3] ? Number(m[3]) : 0)
    return secs > 0 ? secs : null
  }

  // Plain minutes (e.g. "45", "45 min", "45 minutes")
  m = s.match(/^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minutes?)?$/i)
  if (m) {
    const secs = Number(m[1]) * 60
    return secs > 0 ? secs : null
  }

  // Hours (e.g. "1.5 h", "2 hours")
  m = s.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)$/i)
  if (m) {
    const secs = Number(m[1]) * 3600
    return secs > 0 ? secs : null
  }

  return null
}

/**
 * Spatial grid for fast nearest-road-node lookup within `maxDistMeters`.
 */
function createNodeGrid(nodeIds, nodesById, cellDeg = 0.005) {
  /** @type {Map<string, number[]>} */
  const cells = new Map()
  const key = (gx, gy) => `${gx},${gy}`

  for (const id of nodeIds) {
    const coord = nodesById.get(id)
    if (!coord) continue
    const gx = Math.floor(coord[0] / cellDeg)
    const gy = Math.floor(coord[1] / cellDeg)
    const k = key(gx, gy)
    let bucket = cells.get(k)
    if (!bucket) {
      bucket = []
      cells.set(k, bucket)
    }
    bucket.push(id)
  }

  function findNearest(coord, maxDistMeters) {
    const gx0 = Math.floor(coord[0] / cellDeg)
    const gy0 = Math.floor(coord[1] / cellDeg)
    const radius = Math.max(1, Math.ceil(maxDistMeters / 111000 / cellDeg) + 1)

    let bestId = null
    let bestDist = maxDistMeters

    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const bucket = cells.get(key(gx0 + dx, gy0 + dy))
        if (!bucket) continue
        for (let i = 0; i < bucket.length; i++) {
          const id = bucket[i]
          const d = distanceMeters(coord, nodesById.get(id))
          if (d <= bestDist) {
            bestDist = d
            bestId = id
          }
        }
      }
    }

    return bestId === null ? null : { id: bestId, distanceM: bestDist }
  }

  return { findNearest }
}

/**
 * Build an in-memory road graph from deduplicated Overpass OSM elements.
 *
 * @param {any[]} elements OSM nodes, ways, and restriction relations
 * @param {object} [options]
 * @param {{ isPointWithinKm: (lng: number, lat: number, km: number) => boolean } | null} [options.regionIndex=null]
 * @param {number} [options.roadBufferKm=3]
 * @param {number} [options.ferryBufferKm=5]
 * @param {number} [options.ferryJoinMeters=300]
 * @param {number} [options.minComponentNodes=200]
 */
export function buildRoadGraph(elements, options = {}) {
  const regionIndex = options.regionIndex ?? null
  const roadBufferKm = options.roadBufferKm ?? 3
  const ferryBufferKm = options.ferryBufferKm ?? 5
  const ferryJoinMeters = options.ferryJoinMeters ?? 300
  const minComponentNodes = options.minComponentNodes ?? 200

  /** @type {Map<number, [number, number]>} */
  const nodesById = new Map()
  const rawWays = []
  const rawRelations = []

  for (const el of elements) {
    if (el.type === 'node' && typeof el.lon === 'number' && typeof el.lat === 'number') {
      nodesById.set(el.id, [el.lon, el.lat])
    } else if (el.type === 'way' && Array.isArray(el.nodes)) {
      rawWays.push(el)
    } else if (el.type === 'relation' && Array.isArray(el.members)) {
      rawRelations.push(el)
    }
  }

  // 1. Filter ways by tags and spatial proximity
  const keptWays = []
  const roadNodeSet = new Set()
  const ferryNodeUse = new Map()

  for (const way of rawWays) {
    const kind = classifyWay(way.tags)
    if (!kind) continue

    // Remove consecutive duplicate nodes & verify all nodes exist
    const cleanNodes = []
    let allPresent = true
    for (const nid of way.nodes) {
      if (!nodesById.has(nid)) {
        allPresent = false
        break
      }
      if (cleanNodes.length === 0 || cleanNodes[cleanNodes.length - 1] !== nid) {
        cleanNodes.push(nid)
      }
    }
    if (!allPresent || cleanNodes.length < 2) continue

    const isFerry = kind === 'ferry'
    if (regionIndex) {
      if (isFerry) {
        const startC = nodesById.get(cleanNodes[0])
        const endC = nodesById.get(cleanNodes[cleanNodes.length - 1])
        if (
          !regionIndex.isPointWithinKm(startC[0], startC[1], ferryBufferKm) ||
          !regionIndex.isPointWithinKm(endC[0], endC[1], ferryBufferKm)
        ) {
          continue
        }
      } else {
        let nearRegion = false
        for (const nid of cleanNodes) {
          const c = nodesById.get(nid)
          if (regionIndex.isPointWithinKm(c[0], c[1], roadBufferKm)) {
            nearRegion = true
            break
          }
        }
        if (!nearRegion) continue
      }
    }

    const flags = computeWayFlags(way.tags, isFerry)
    const ferryDurationS = isFerry ? parseDurationSeconds(way.tags.duration) : null

    keptWays.push({
      id: way.id,
      isFerry,
      flags,
      tags: way.tags,
      ferryDurationS,
      nodes: cleanNodes,
    })

    if (isFerry) {
      for (const nid of cleanNodes) {
        ferryNodeUse.set(nid, (ferryNodeUse.get(nid) ?? 0) + 1)
      }
    } else {
      for (const nid of cleanNodes) {
        roadNodeSet.add(nid)
      }
    }
  }

  // 2. Join dangling ferry ends to the nearest road node within 300 m
  let ferriesJoined = 0
  if (roadNodeSet.size > 0 && ferryJoinMeters > 0) {
    const roadGrid = createNodeGrid(roadNodeSet, nodesById)
    const joinedSharedPiers = new Set()
    const extraConnectors = []

    const tryJoinEndpoint = (way, isStart) => {
      const nodeId = isStart ? way.nodes[0] : way.nodes[way.nodes.length - 1]
      if (roadNodeSet.has(nodeId)) return
      const match = roadGrid.findNearest(nodesById.get(nodeId), ferryJoinMeters)
      if (!match || match.id === nodeId) return

      const useCount = ferryNodeUse.get(nodeId) ?? 0
      if (useCount <= 1) {
        const otherEnd = isStart ? way.nodes[way.nodes.length - 1] : way.nodes[0]
        if (match.id === otherEnd && way.nodes.length === 2) return
        if (isStart) way.nodes.unshift(match.id)
        else way.nodes.push(match.id)
        ferriesJoined++
      } else if (!joinedSharedPiers.has(nodeId)) {
        // Shared ferry terminal node: add one short ferry connector edge to the nearest road node
        joinedSharedPiers.add(nodeId)
        extraConnectors.push({
          id: -1000000 - extraConnectors.length,
          isFerry: true,
          flags: FLAG_BOTH | FLAG_FERRY,
          tags: {},
          ferryDurationS: null,
          nodes: [match.id, nodeId],
        })
        ferriesJoined++
      }
    }

    for (const way of keptWays) {
      if (!way.isFerry) continue
      tryJoinEndpoint(way, true)
      tryJoinEndpoint(way, false)
    }

    for (const conn of extraConnectors) {
      keptWays.push(conn)
    }
  }

  // 3. Count node usage across all kept ways to identify split nodes
  //    (nodes used by >= 2 kept ways, or >= 2 times by one way)
  const nodeUseCount = new Map()
  for (const way of keptWays) {
    for (const nid of way.nodes) {
      nodeUseCount.set(nid, (nodeUseCount.get(nid) ?? 0) + 1)
    }
  }

  // 4. Split ways at split nodes into edges; junctions & dead ends become graph nodes
  /** @type {Map<number, number>} */
  const osmNodeToIdx = new Map()
  /** @type {number[]} */
  const graphNodeOsmIds = []

  function getOrCreateNode(osmId) {
    let idx = osmNodeToIdx.get(osmId)
    if (idx === undefined) {
      idx = graphNodeOsmIds.length
      osmNodeToIdx.set(osmId, idx)
      graphNodeOsmIds.push(osmId)
    }
    return idx
  }

  const rawEdges = []
  const density = createStreetDensity(rawWays, nodesById)

  for (const way of keptWays) {
    const nList = way.nodes
    const wayCoords = nList.map((nid) => nodesById.get(nid))
    const totalWayLengthM = way.isFerry && way.ferryDurationS !== null ? polylineLengthMeters(wayCoords) : 0

    let startIdx = 0
    for (let i = 1; i < nList.length; i++) {
      const isEnd = i === nList.length - 1
      const isSplit = isEnd || (nodeUseCount.get(nList[i]) ?? 0) >= 2
      if (!isSplit) continue

      const subNodes = nList.slice(startIdx, i + 1)
      const subCoords = wayCoords.slice(startIdx, i + 1)
      const lengthM = polylineLengthMeters(subCoords)

      let durationS
      if (way.isFerry && way.ferryDurationS !== null) {
        durationS = totalWayLengthM > 0 ? way.ferryDurationS * (lengthM / totalWayLengthM) : way.ferryDurationS
      } else {
        durationS = 0
        for (let p = 1; p < subCoords.length; p++) {
          const [a, b] = [subCoords[p - 1], subCoords[p]]
          const speedKmh = way.isFerry
            ? DEFAULT_FERRY_KMH
            : computeRoadSpeedKmh(way.tags, density((a[0] + b[0]) / 2, (a[1] + b[1]) / 2))
          durationS += polylineLengthMeters([a, b]) / (speedKmh / 3.6)
        }
      }

      const fromNode = getOrCreateNode(subNodes[0])
      const toNode = getOrCreateNode(subNodes[subNodes.length - 1])

      rawEdges.push({
        osmWayId: way.id,
        from: fromNode,
        to: toNode,
        coords: subCoords,
        lengthDm: Math.round(lengthM * 10),
        durationDs: Math.max(1, Math.round(durationS * 10)),
        flags: way.flags,
      })

      startIdx = i
    }
  }

  // 5. Prune disconnected components smaller than minComponentNodes (after ferries are joined)
  const numRawNodes = graphNodeOsmIds.length
  const adj = Array.from({ length: numRawNodes }, () => [])
  for (let eIdx = 0; eIdx < rawEdges.length; eIdx++) {
    const e = rawEdges[eIdx]
    adj[e.from].push(e.to)
    adj[e.to].push(e.from)
  }

  const keepNode = new Uint8Array(numRawNodes)
  const visited = new Uint8Array(numRawNodes)
  let droppedComponents = 0

  for (let n = 0; n < numRawNodes; n++) {
    if (visited[n]) continue
    const comp = [n]
    visited[n] = 1
    for (let head = 0; head < comp.length; head++) {
      const u = comp[head]
      const nbrs = adj[u]
      for (let k = 0; k < nbrs.length; k++) {
        const v = nbrs[k]
        if (!visited[v]) {
          visited[v] = 1
          comp.push(v)
        }
      }
    }
    if (comp.length >= minComponentNodes) {
      for (let k = 0; k < comp.length; k++) keepNode[comp[k]] = 1
    } else {
      droppedComponents++
    }
  }

  // Remap kept nodes and edges to compact indices
  const oldToNewNode = new Int32Array(numRawNodes).fill(-1)
  /** @type {Map<number, number>} */
  const osmNodeToFinal = new Map()
  const finalNodeLngs = []
  const finalNodeLats = []

  for (let oldIdx = 0; oldIdx < numRawNodes; oldIdx++) {
    if (!keepNode[oldIdx]) continue
    const newIdx = finalNodeLngs.length
    oldToNewNode[oldIdx] = newIdx
    const osmId = graphNodeOsmIds[oldIdx]
    osmNodeToFinal.set(osmId, newIdx)
    const coord = nodesById.get(osmId)
    finalNodeLngs.push(Math.round(coord[0] * 1e6))
    finalNodeLats.push(Math.round(coord[1] * 1e6))
  }

  const finalEdges = []
  /** @type {Map<number, number[]>} */
  const edgesByOsmWay = new Map()
  /** @type {Array<number[]>} */
  const incidentEdges = Array.from({ length: finalNodeLngs.length }, () => [])

  for (const e of rawEdges) {
    const newFrom = oldToNewNode[e.from]
    const newTo = oldToNewNode[e.to]
    if (newFrom === -1 || newTo === -1) continue

    const edgeIdx = finalEdges.length
    const edgeObj = {
      id: edgeIdx,
      osmWayId: e.osmWayId,
      from: newFrom,
      to: newTo,
      coords: e.coords,
      lengthDm: e.lengthDm,
      durationDs: e.durationDs,
      flags: e.flags,
    }
    finalEdges.push(edgeObj)

    let wayList = edgesByOsmWay.get(e.osmWayId)
    if (!wayList) {
      wayList = []
      edgesByOsmWay.set(e.osmWayId, wayList)
    }
    wayList.push(edgeIdx)

    incidentEdges[newFrom].push(edgeIdx)
    if (newTo !== newFrom) incidentEdges[newTo].push(edgeIdx)
  }

  // 6. Build turn restrictions (single via node: no_* -> banned triple; only_* -> ban all other leaving edges)
  const canEnter = (edge, node) =>
    (edge.to === node && (edge.flags & FLAG_FWD) !== 0) ||
    (edge.from === node && (edge.flags & FLAG_BACK) !== 0)
  const canLeave = (edge, node) =>
    (edge.from === node && (edge.flags & FLAG_FWD) !== 0) ||
    (edge.to === node && (edge.flags & FLAG_BACK) !== 0)

  const banSet = new Set()
  const restrictions = []
  const addBan = (inId, viaId, outId) => {
    const key = `${inId}:${viaId}:${outId}`
    if (banSet.has(key)) return
    banSet.add(key)
    restrictions.push(inId, viaId, outId)
  }

  for (const rel of rawRelations) {
    if (normTag(rel.tags?.type) !== 'restriction') continue
    const rType = normTag(rel.tags?.restriction)
    if (!rType.startsWith('no_') && !rType.startsWith('only_')) continue

    const viaMembers = rel.members.filter((m) => m.role === 'via')
    if (viaMembers.length !== 1 || viaMembers[0].type !== 'node') continue

    const viaNode = osmNodeToFinal.get(viaMembers[0].ref)
    if (viaNode === undefined) continue

    const fromWays = rel.members.filter((m) => m.role === 'from' && m.type === 'way').map((m) => m.ref)
    const toWays = rel.members.filter((m) => m.role === 'to' && m.type === 'way').map((m) => m.ref)
    if (fromWays.length === 0 || toWays.length === 0) continue

    const inEdges = []
    for (const wid of fromWays) {
      const list = edgesByOsmWay.get(wid)
      if (!list) continue
      for (const eId of list) {
        if (canEnter(finalEdges[eId], viaNode)) inEdges.push(eId)
      }
    }

    const outEdges = []
    for (const wid of toWays) {
      const list = edgesByOsmWay.get(wid)
      if (!list) continue
      for (const eId of list) {
        if (canLeave(finalEdges[eId], viaNode)) outEdges.push(eId)
      }
    }

    if (inEdges.length === 0 || outEdges.length === 0) continue

    if (rType.startsWith('no_')) {
      for (const inId of inEdges) {
        for (const outId of outEdges) {
          addBan(inId, viaNode, outId)
        }
      }
    } else {
      // only_*: ban every other edge leaving viaNode
      const allowedOut = new Set(outEdges)
      const allLeaving = incidentEdges[viaNode].filter((eId) => canLeave(finalEdges[eId], viaNode))
      for (const inId of inEdges) {
        for (const outId of allLeaving) {
          if (!allowedOut.has(outId)) {
            addBan(inId, viaNode, outId)
          }
        }
      }
    }
  }

  // 7. Pack into typed arrays matching docs/agy/road-file.md
  const numNodes = finalNodeLngs.length
  const numEdges = finalEdges.length
  let numPoints = 0
  for (const e of finalEdges) numPoints += e.coords.length

  const nodeLng = Int32Array.from(finalNodeLngs)
  const nodeLat = Int32Array.from(finalNodeLats)
  const edgeFrom = new Uint32Array(numEdges)
  const edgeTo = new Uint32Array(numEdges)
  const edgePointStart = new Uint32Array(numEdges + 1)
  const edgeLength = new Uint32Array(numEdges)
  const edgeDuration = new Uint32Array(numEdges)
  const pointLng = new Int32Array(numPoints)
  const pointLat = new Int32Array(numPoints)
  const edgeFlags = new Uint8Array(numEdges)

  let pOff = 0
  for (let i = 0; i < numEdges; i++) {
    const e = finalEdges[i]
    edgeFrom[i] = e.from
    edgeTo[i] = e.to
    edgePointStart[i] = pOff
    edgeLength[i] = e.lengthDm
    edgeDuration[i] = e.durationDs
    edgeFlags[i] = e.flags

    for (let k = 0; k < e.coords.length; k++) {
      pointLng[pOff] = Math.round(e.coords[k][0] * 1e6)
      pointLat[pOff] = Math.round(e.coords[k][1] * 1e6)
      pOff++
    }
  }
  edgePointStart[numEdges] = pOff

  return {
    graph: {
      nodeLng,
      nodeLat,
      edgeFrom,
      edgeTo,
      edgePointStart,
      edgeLength,
      edgeDuration,
      pointLng,
      pointLat,
      restrictions: Uint32Array.from(restrictions),
      edgeFlags,
    },
    stats: {
      nodes: numNodes,
      edges: numEdges,
      points: numPoints,
      restrictions: restrictions.length / 3,
      ferriesJoined,
      droppedComponents,
    },
  }
}

/**
 * Encode a RoadGraph into the exact binary format specified in `docs/agy/road-file.md`.
 *
 * @param {object} graph
 * @returns {ArrayBuffer}
 */
export function encodeRoads(graph) {
  const nodes = graph.nodeLng.length
  const edges = graph.edgeFrom.length
  const points = graph.pointLng.length
  const restrictions = graph.restrictions.length / 3

  let header = JSON.stringify({ version: 1, nodes, edges, points, restrictions })
  const textEncoder = new TextEncoder()
  let headerBytes = textEncoder.encode(header)
  const pad = (4 - ((4 + headerBytes.byteLength) % 4)) % 4
  if (pad > 0) {
    header += ' '.repeat(pad)
    headerBytes = textEncoder.encode(header)
  }

  const wordCount =
    nodes + // nodeLng
    nodes + // nodeLat
    edges + // edgeFrom
    edges + // edgeTo
    (edges + 1) + // edgePointStart
    edges + // edgeLength
    edges + // edgeDuration
    points + // pointLng
    points + // pointLat
    restrictions * 3 // restriction

  const totalBytes = 4 + headerBytes.byteLength + wordCount * 4 + edges
  const buf = new ArrayBuffer(totalBytes)
  const view = new DataView(buf)
  view.setUint32(0, headerBytes.byteLength, true)
  new Uint8Array(buf, 4, headerBytes.byteLength).set(headerBytes)

  let offset = 4 + headerBytes.byteLength
  const writeI32 = (arr) => {
    new Int32Array(buf, offset, arr.length).set(arr)
    offset += arr.length * 4
  }
  const writeU32 = (arr) => {
    new Uint32Array(buf, offset, arr.length).set(arr)
    offset += arr.length * 4
  }

  writeI32(graph.nodeLng)
  writeI32(graph.nodeLat)
  writeU32(graph.edgeFrom)
  writeU32(graph.edgeTo)
  writeU32(graph.edgePointStart)
  writeU32(graph.edgeLength)
  writeU32(graph.edgeDuration)
  writeI32(graph.pointLng)
  writeI32(graph.pointLat)
  writeU32(graph.restrictions)
  new Uint8Array(buf, offset, edges).set(graph.edgeFlags)

  return buf
}

/**
 * Decode a `roads.bin` buffer back into a RoadGraph (validating header and byte length).
 *
 * @param {ArrayBuffer | Uint8Array} buffer
 */
export function parseRoads(buffer) {
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : buffer instanceof ArrayBuffer
        ? new Uint8Array(buffer)
        : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)

  if (bytes.byteLength < 8) {
    throw new Error('Invalid road file: buffer too short')
  }

  // Ensure an aligned ArrayBuffer copy if byteOffset is not 4-byte aligned
  const aligned =
    bytes.byteOffset % 4 === 0
      ? bytes
      : new Uint8Array(bytes.slice())

  const view = new DataView(aligned.buffer, aligned.byteOffset, aligned.byteLength)
  const headerLen = view.getUint32(0, true)
  if (headerLen === 0 || (4 + headerLen) % 4 !== 0 || 4 + headerLen > aligned.byteLength) {
    throw new Error(`Invalid road file: bad header length ${headerLen}`)
  }

  const header = JSON.parse(new TextDecoder().decode(aligned.subarray(4, 4 + headerLen)))
  if (header?.version !== 1) {
    throw new Error(`Unsupported road file version: ${header?.version}`)
  }

  const { nodes, edges, points, restrictions } = header
  for (const [k, v] of Object.entries({ nodes, edges, points, restrictions })) {
    if (!Number.isInteger(v) || v < 0) {
      throw new Error(`Invalid road file header count ${k}=${v}`)
    }
  }

  const expectedBytes =
    4 +
    headerLen +
    (nodes * 2 + edges * 4 + (edges + 1) + points * 2 + restrictions * 3) * 4 +
    edges
  if (aligned.byteLength !== expectedBytes) {
    throw new Error(`Invalid road file size: expected ${expectedBytes}, got ${aligned.byteLength}`)
  }

  let offset = aligned.byteOffset + 4 + headerLen
  const readI32 = (len) => {
    const arr = new Int32Array(aligned.buffer, offset, len)
    offset += len * 4
    return arr
  }
  const readU32 = (len) => {
    const arr = new Uint32Array(aligned.buffer, offset, len)
    offset += len * 4
    return arr
  }

  const nodeLng = readI32(nodes)
  const nodeLat = readI32(nodes)
  const edgeFrom = readU32(edges)
  const edgeTo = readU32(edges)
  const edgePointStart = readU32(edges + 1)
  const edgeLength = readU32(edges)
  const edgeDuration = readU32(edges)
  const pointLng = readI32(points)
  const pointLat = readI32(points)
  const restrictionsArr = readU32(restrictions * 3)
  const edgeFlags = new Uint8Array(aligned.buffer, offset, edges)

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
    restrictions: restrictionsArr,
    edgeFlags,
  }
}
