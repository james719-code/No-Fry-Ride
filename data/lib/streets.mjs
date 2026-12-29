const CELL = 0.005
const STREETS = /^(residential|living_street|service|unclassified|tertiary|secondary|primary|trunk)$/
const M_LAT = 111_195
const M_LNG = M_LAT * Math.cos((13.4 * Math.PI) / 180)

/**
 * Tells how built-up a place is, from the kilometres of street per square kilometre around it.
 * Open country is below 2, a town centre above 11.
 * @param {Iterable<{ tags?: Record<string, string>, nodes: number[] }>} ways
 * @param {Map<number, [number, number]>} nodesById
 * @returns {(lng: number, lat: number) => number}
 */
export function createStreetDensity(ways, nodesById) {
  const cells = new Map()
  for (const way of ways) {
    if (!STREETS.test(way.tags?.highway ?? '')) continue
    for (let i = 1; i < way.nodes.length; i++) {
      const a = nodesById.get(way.nodes[i - 1])
      const b = nodesById.get(way.nodes[i])
      if (!a || !b) continue
      const key = `${Math.floor((a[0] + b[0]) / 2 / CELL)}_${Math.floor((a[1] + b[1]) / 2 / CELL)}`
      cells.set(key, (cells.get(key) ?? 0) + Math.hypot((b[0] - a[0]) * M_LNG, (b[1] - a[1]) * M_LAT) / 1000)
    }
  }
  const area = ((3 * CELL * M_LNG) / 1000) * ((3 * CELL * M_LAT) / 1000)
  return (lng, lat) => {
    const x = Math.floor(lng / CELL)
    const y = Math.floor(lat / CELL)
    let km = 0
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) km += cells.get(`${x + i}_${y + j}`) ?? 0
    return km / area
  }
}
