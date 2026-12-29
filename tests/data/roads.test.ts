import { describe, expect, it } from 'vitest'
import { createRegionIndex } from '../../data/lib/geo.mjs'
import { deduplicateOverpassElements, splitBounds } from '../../data/lib/overpass.mjs'
import {
  buildRoadGraph,
  classifyWay,
  computeRoadSpeedKmh,
  computeWayFlags,
  encodeRoads,
  FLAG_BACK,
  FLAG_BOTH,
  FLAG_FERRY,
  FLAG_FWD,
  parseDurationSeconds,
  parseRoads,
} from '../../data/lib/roads.mjs'

const node = (id: number, lon: number, lat: number) => ({ type: 'node', id, lon, lat })
const way = (id: number, nodes: number[], tags: Record<string, string>) => ({ type: 'way', id, nodes, tags })
const rel = (
  id: number,
  members: Array<{ type: string; ref: number; role: string }>,
  tags: Record<string, string>,
) => ({ type: 'relation', id, members, tags })

describe('road filtering, speeds, and one-way flags', () => {
  it('classifies allowed highways, service/track filters, access blocks, and ferries', () => {
    expect(classifyWay({ highway: 'primary' })).toBe('road')
    expect(classifyWay({ highway: 'secondary_link' })).toBe('road')
    expect(classifyWay({ highway: 'service' })).toBe('road')
    expect(classifyWay({ highway: 'service', service: 'parking_aisle' })).toBeNull()
    expect(classifyWay({ highway: 'service', service: 'driveway' })).toBeNull()
    expect(classifyWay({ highway: 'track', tracktype: 'grade1' })).toBe('road')
    expect(classifyWay({ highway: 'track', tracktype: 'grade2' })).toBe('road')
    expect(classifyWay({ highway: 'track', tracktype: 'grade3' })).toBeNull()
    expect(classifyWay({ highway: 'track' })).toBeNull()
    expect(classifyWay({ highway: 'footway' })).toBeNull()
    expect(classifyWay({ highway: 'primary', access: 'private' })).toBeNull()
    expect(classifyWay({ highway: 'residential', vehicle: 'no' })).toBeNull()
    expect(classifyWay({ highway: 'tertiary', motor_vehicle: 'private' })).toBeNull()
    expect(classifyWay({ route: 'ferry' })).toBe('ferry')
    expect(classifyWay({ route: 'ferry', access: 'no' })).toBeNull()
  })

  it('handles one-way rules for oneway tags, roundabouts, and motorways', () => {
    expect(computeWayFlags({ highway: 'primary' })).toBe(FLAG_BOTH)
    expect(computeWayFlags({ highway: 'primary', oneway: 'yes' })).toBe(FLAG_FWD)
    expect(computeWayFlags({ highway: 'primary', oneway: '1' })).toBe(FLAG_FWD)
    expect(computeWayFlags({ highway: 'primary', oneway: 'true' })).toBe(FLAG_FWD)
    expect(computeWayFlags({ highway: 'primary', oneway: '-1' })).toBe(FLAG_BACK)
    expect(computeWayFlags({ highway: 'secondary', junction: 'roundabout' })).toBe(FLAG_FWD)
    expect(computeWayFlags({ highway: 'motorway' })).toBe(FLAG_FWD)
    expect(computeWayFlags({ highway: 'motorway', oneway: 'no' })).toBe(FLAG_BOTH)
    expect(computeWayFlags({ route: 'ferry' }, true)).toBe(FLAG_BOTH | FLAG_FERRY)
    expect(computeWayFlags({ route: 'ferry', oneway: 'yes' }, true)).toBe(FLAG_FWD | FLAG_FERRY)
  })

  it('computes free-flow speeds, maxspeed caps, unpaved factor, and ferry durations', () => {
    expect(computeRoadSpeedKmh({ highway: 'motorway' })).toBe(80)
    expect(computeRoadSpeedKmh({ highway: 'trunk' })).toBe(58)
    expect(computeRoadSpeedKmh({ highway: 'primary' })).toBe(43)
    expect(computeRoadSpeedKmh({ highway: 'primary_link' })).toBe(35)
    expect(computeRoadSpeedKmh({ highway: 'residential' })).toBe(15)
    // Slower in town, evenly in between, and no slower past the densest step
    expect(computeRoadSpeedKmh({ highway: 'trunk' }, 7.25)).toBeCloseTo(48, 5)
    expect(computeRoadSpeedKmh({ highway: 'trunk' }, 13)).toBe(38)
    expect(computeRoadSpeedKmh({ highway: 'trunk' }, 40)).toBe(38)
    // A limit slows a road down but never speeds it up
    expect(computeRoadSpeedKmh({ highway: 'primary', maxspeed: '40' })).toBeCloseTo(34, 5)
    expect(computeRoadSpeedKmh({ highway: 'primary', maxspeed: '80' })).toBe(43)
    expect(computeRoadSpeedKmh({ highway: 'primary', surface: 'gravel' })).toBeCloseTo(43 * 0.6, 5)

    expect(parseDurationSeconds('01:30')).toBe(5400)
    expect(parseDurationSeconds('45')).toBe(2700)
    expect(parseDurationSeconds('00:25:30')).toBe(1530)
    expect(parseDurationSeconds('PT2H15M')).toBe(8100)
    expect(parseDurationSeconds('invalid')).toBeNull()
  })
})

describe('way splitting, turn restrictions, ferry joining, and roads.bin round trip', () => {
  it('splits ways at shared intersections and self-repeated nodes, keeping interior shape points out of nodes', () => {
    // Way 1: 1 - 2 - 3 - 4 (node 2 is shape-only; node 3 is shared with Way 2)
    // Way 2: 5 - 3 - 6
    // Way 3 (lasso): 7 - 8 - 9 - 8 (node 8 used twice by one way)
    const elements = [
      node(1, 123.0, 13.0),
      node(2, 123.005, 13.0),
      node(3, 123.01, 13.0),
      node(4, 123.02, 13.0),
      node(5, 123.01, 12.99),
      node(6, 123.01, 13.01),
      node(7, 123.03, 13.0),
      node(8, 123.04, 13.0),
      node(9, 123.045, 13.005),
      way(10, [1, 2, 3, 4], { highway: 'primary' }),
      way(20, [5, 3, 6], { highway: 'secondary' }),
      way(30, [7, 8, 9, 8], { highway: 'residential' }),
    ]

    const { graph, stats } = buildRoadGraph(elements, { minComponentNodes: 0 })
    // Nodes: 1, 3, 4, 5, 6, 7, 8 (NOT 2, NOT 9) -> 7 graph nodes
    expect(stats.nodes).toBe(7)
    // Edges: (1->2->3), (3->4), (5->3), (3->6), (7->8), (8->9->8) -> 6 edges
    expect(stats.edges).toBe(6)
    // First edge (1->2->3) has 3 shape points including both end nodes
    expect(graph.edgePointStart[1] - graph.edgePointStart[0]).toBe(3)
    expect(graph.pointLng[0]).toBe(Math.round(123.0 * 1e6))
    expect(graph.pointLng[1]).toBe(Math.round(123.005 * 1e6))
    expect(graph.pointLng[2]).toBe(Math.round(123.01 * 1e6))
  })

  it('encodes no_* and only_* turn restrictions at a single via node', () => {
    // 4-way cross centered at node 5:
    // West 1 -> 5 (way 100), East 5 -> 2 (way 101), North 5 -> 3 (way 102), South 5 -> 4 (way 103)
    const elements = [
      node(1, 123.0, 13.0),
      node(2, 123.02, 13.0),
      node(3, 123.01, 13.01),
      node(4, 123.01, 12.99),
      node(5, 123.01, 13.0),
      way(100, [1, 5], { highway: 'primary' }),
      way(101, [5, 2], { highway: 'primary' }),
      way(102, [5, 3], { highway: 'secondary' }),
      way(103, [5, 4], { highway: 'secondary' }),
      // From West (100) via 5: no_left_turn to North (102)
      rel(
        500,
        [
          { type: 'way', ref: 100, role: 'from' },
          { type: 'node', ref: 5, role: 'via' },
          { type: 'way', ref: 102, role: 'to' },
        ],
        { type: 'restriction', restriction: 'no_left_turn' },
      ),
      // From East (101) via 5: only_straight_on to West (100) -> must ban North (102), South (103), and U-turn (101)
      rel(
        501,
        [
          { type: 'way', ref: 101, role: 'from' },
          { type: 'node', ref: 5, role: 'via' },
          { type: 'way', ref: 100, role: 'to' },
        ],
        { type: 'restriction', restriction: 'only_straight_on' },
      ),
      // Ignored: via is a way, not a single node
      rel(
        502,
        [
          { type: 'way', ref: 102, role: 'from' },
          { type: 'way', ref: 100, role: 'via' },
          { type: 'way', ref: 103, role: 'to' },
        ],
        { type: 'restriction', restriction: 'no_right_turn' },
      ),
    ]

    const { graph, stats } = buildRoadGraph(elements, { minComponentNodes: 0 })
    // Edge indices correspond to way order: 0=w100, 1=w101, 2=w102, 3=w103
    // Via node 5 is node index 1 (nodes created in order: 1->0, 5->1, 2->2, 3->3, 4->4)
    const viaIdx = graph.edgeTo[0]
    const triples: [number, number, number][] = []
    for (let i = 0; i < graph.restrictions.length; i += 3) {
      triples.push([graph.restrictions[i], graph.restrictions[i + 1], graph.restrictions[i + 2]])
    }

    // no_left_turn: [0, via, 2]
    expect(triples).toContainEqual([0, viaIdx, 2])
    // only_straight_on from edge 1 -> only edge 0 allowed, so 1, 2, 3 leaving viaIdx are banned
    expect(triples).toContainEqual([1, viaIdx, 1])
    expect(triples).toContainEqual([1, viaIdx, 2])
    expect(triples).toContainEqual([1, viaIdx, 3])
    expect(triples).not.toContainEqual([1, viaIdx, 0])
    expect(stats.restrictions).toBe(4)
  })

  it('joins ferry ends within 300 m to the nearest road node and drops small disconnected fragments', () => {
    // Island A: road 1-2-3 where node 2 is an interior node 120 m from ferry start 10
    // Island B: road 4-5 where node 4 is 150 m from ferry end 11
    // Disconnected tiny fragment C: road 20-21 far away
    // Far ferry end 30-31 (> 300 m from roads) stays unjoined
    const elements = [
      // Island A road
      node(1, 123.0, 13.0),
      node(2, 123.01, 13.0),
      node(3, 123.02, 13.0),
      // Island B road
      node(4, 123.05, 13.0),
      node(5, 123.06, 13.0),
      // Ferry starting ~110 m south of node 2, ending ~110 m south of node 4
      node(10, 123.01, 12.999),
      node(11, 123.05, 12.999),
      // Isolated fragment
      node(20, 123.5, 13.5),
      node(21, 123.51, 13.5),
      way(100, [1, 2, 3], { highway: 'primary' }),
      way(200, [4, 5], { highway: 'primary' }),
      way(300, [10, 11], { route: 'ferry', duration: '00:30' }),
      way(400, [20, 21], { highway: 'residential' }),
    ]

    // With minComponentNodes = 4, Island A (3 nodes) + Island B (2 nodes) = 5 connected nodes via ferry!
    // Fragment C (2 nodes) is dropped!
    const { graph, stats } = buildRoadGraph(elements, { minComponentNodes: 4 })
    expect(stats.ferriesJoined).toBe(2)
    expect(stats.droppedComponents).toBe(1)
    expect(stats.nodes).toBe(5) // 1, 2, 3, 4, 5
    expect(stats.edges).toBe(4) // 1-2, 2-3, 4-5, and joined ferry 2-10-11-4

    // Find the ferry edge and verify its flag, duration (~30 min = 18000 tenths of sec), and shape
    const ferryIdx = [...graph.edgeFlags].findIndex((f) => (f & FLAG_FERRY) !== 0)
    expect(ferryIdx).toBeGreaterThanOrEqual(0)
    expect(graph.edgeDuration[ferryIdx]).toBe(18000)
    expect(graph.edgePointStart[ferryIdx + 1] - graph.edgePointStart[ferryIdx]).toBe(4)
  })

  it('filters roads (3 km) and ferries (both ends 5 km) against a region polygon', () => {
    const squareRegion = createRegionIndex({
      type: 'Polygon',
      coordinates: [
        [
          [123.0, 13.0],
          [123.2, 13.0],
          [123.2, 13.2],
          [123.0, 13.2],
          [123.0, 13.0],
        ],
      ],
    })

    const elements = [
      // Inside road
      node(1, 123.05, 13.05),
      node(2, 123.1, 13.05),
      // Far road (~25 km away)
      node(3, 123.45, 13.05),
      node(4, 123.5, 13.05),
      // Ferry with one end inside and one end > 5 km outside -> dropped
      node(5, 123.15, 13.1),
      node(6, 123.35, 13.1),
      way(10, [1, 2], { highway: 'primary' }),
      way(11, [3, 4], { highway: 'primary' }),
      way(12, [5, 6], { route: 'ferry' }),
    ]

    const { stats } = buildRoadGraph(elements, { regionIndex: squareRegion, minComponentNodes: 0 })
    expect(stats.edges).toBe(1)
    expect(stats.nodes).toBe(2)
  })

  it('round-trips roads.bin cleanly through encodeRoads and parseRoads', () => {
    const elements = [
      node(1, 123.0, 13.0),
      node(2, 123.005, 13.002),
      node(3, 123.01, 13.0),
      node(4, 123.02, 13.0),
      way(10, [1, 2, 3], { highway: 'motorway' }),
      way(20, [3, 4], { highway: 'primary', oneway: '-1' }),
      rel(
        99,
        [
          { type: 'way', ref: 10, role: 'from' },
          { type: 'node', ref: 3, role: 'via' },
          { type: 'way', ref: 20, role: 'to' },
        ],
        { type: 'restriction', restriction: 'no_straight_on' },
      ),
    ]

    const { graph } = buildRoadGraph(elements, { minComponentNodes: 0 })
    const buf = encodeRoads(graph)

    // Verify 4-byte header alignment per docs/agy/road-file.md
    const headerLen = new DataView(buf).getUint32(0, true)
    expect((4 + headerLen) % 4).toBe(0)

    const decoded = parseRoads(buf)
    expect([...decoded.nodeLng]).toEqual([...graph.nodeLng])
    expect([...decoded.nodeLat]).toEqual([...graph.nodeLat])
    expect([...decoded.edgeFrom]).toEqual([...graph.edgeFrom])
    expect([...decoded.edgeTo]).toEqual([...graph.edgeTo])
    expect([...decoded.edgePointStart]).toEqual([...graph.edgePointStart])
    expect([...decoded.edgeLength]).toEqual([...graph.edgeLength])
    expect([...decoded.edgeDuration]).toEqual([...graph.edgeDuration])
    expect([...decoded.pointLng]).toEqual([...graph.pointLng])
    expect([...decoded.pointLat]).toEqual([...graph.pointLat])
    expect([...decoded.restrictions]).toEqual([...graph.restrictions])
    expect([...decoded.edgeFlags]).toEqual([...graph.edgeFlags])

    // Rejects invalid / HTML buffers
    expect(() => parseRoads(new TextEncoder().encode('<!doctype html><html></html>'))).toThrow()
  })

  it('splits Bicol into 6 boxes and deduplicates overlapping Overpass elements', () => {
    const boxes = splitBounds(undefined, 2, 3)
    expect(boxes).toHaveLength(6)

    const merged = deduplicateOverpassElements([
      { elements: [node(1, 123, 13), way(10, [1, 2], { highway: 'primary' })] },
      { elements: [node(1, 123, 13), node(2, 123.01, 13), way(10, [1, 2], { highway: 'primary' })] },
    ])
    expect(merged).toHaveLength(3)
  })
})
