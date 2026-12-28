import { bundleNameForTile } from './bundle.mjs'
import { tilesInBounds } from './geo.mjs'

export const LOW_ZOOM_BOUNDS = {
  west: 121.5,
  south: 11.0,
  east: 125.2,
  north: 15.2,
}

/**
 * Enumerate all vector tiles from z0 to z15 for Bicol:
 * - z0..z8: every tile overlapping `LOW_ZOOM_BOUNDS` (lng 121.5..125.2, lat 11.0..15.2)
 * - z9..z15: every tile within `bufferKm` (default 5 km) of the region (exact quadtree pruning)
 *
 * Grouped into bundles:
 * - z0..z9 -> "base"
 * - z10..z12 -> "10-{px}-{py}"
 * - z13..z15 -> "13-{px}-{py}"
 *
 * @param {{ bounds: { west: number, south: number, east: number, north: number }, isTileWithinKm: (z: number, x: number, y: number, km: number) => boolean }} regionIndex
 * @param {{ minZoom?: number, maxZoom?: number, bufferKm?: number, lowZoomBounds?: { west: number, south: number, east: number, north: number } }} [options]
 */
export function enumerateBicolTiles(regionIndex, options = {}) {
  const minZoom = options.minZoom ?? 0
  const maxZoom = options.maxZoom ?? 15
  const bufferKm = options.bufferKm ?? 5
  const lowZoomBounds = options.lowZoomBounds ?? LOW_ZOOM_BOUNDS

  /** @type {Array<{ z: number, x: number, y: number }>} */
  const allTiles = []

  // z0..z8: box overlap
  const lowMax = Math.min(8, maxZoom)
  for (let z = minZoom; z <= lowMax; z++) {
    const list = tilesInBounds(lowZoomBounds, z)
    for (const t of list) allTiles.push(t)
  }

  // z9..z15: exact hierarchical quadtree filtering within bufferKm of region
  if (maxZoom >= 9) {
    const startZ = Math.max(9, minZoom)
    const padDeg = (bufferKm / 111) * 1.25
    const searchBounds = {
      west: regionIndex.bounds.west - padDeg,
      south: regionIndex.bounds.south - padDeg,
      east: regionIndex.bounds.east + padDeg,
      north: regionIndex.bounds.north + padDeg,
    }

    let frontier = tilesInBounds(searchBounds, startZ).filter((t) =>
      regionIndex.isTileWithinKm(t.z, t.x, t.y, bufferKm),
    )

    for (let z = startZ; z <= maxZoom; z++) {
      for (const t of frontier) allTiles.push(t)
      if (z === maxZoom) break

      const next = []
      const nz = z + 1
      for (const t of frontier) {
        const bx = t.x * 2
        const by = t.y * 2
        const children = [
          { z: nz, x: bx, y: by },
          { z: nz, x: bx + 1, y: by },
          { z: nz, x: bx, y: by + 1 },
          { z: nz, x: bx + 1, y: by + 1 },
        ]
        for (const child of children) {
          if (regionIndex.isTileWithinKm(child.z, child.x, child.y, bufferKm)) {
            next.push(child)
          }
        }
      }
      frontier = next
    }
  }

  /** @type {Map<string, Array<{ z: number, x: number, y: number }>>} */
  const byBundle = new Map()
  for (const t of allTiles) {
    const name = bundleNameForTile(t.z, t.x, t.y)
    let list = byBundle.get(name)
    if (!list) {
      list = []
      byBundle.set(name, list)
    }
    list.push(t)
  }

  return { tiles: allTiles, byBundle }
}

/**
 * Sort bundle names deterministically with `"base"` first, then zoom/x/y order.
 * @param {string[]} names
 * @returns {string[]}
 */
export function sortBundleNames(names) {
  return [...names].sort((a, b) => {
    if (a === 'base') return b === 'base' ? 0 : -1
    if (b === 'base') return 1
    const [az, ax, ay] = a.split('-').map(Number)
    const [bz, bx, by] = b.split('-').map(Number)
    return az - bz || ax - bx || ay - by
  })
}

/**
 * Run async tasks over `items` with at most `concurrency` workers in flight.
 *
 * @template T, R
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T, index: number) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
export async function runWithConcurrency(items, concurrency, fn) {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1))
  const results = new Array(items.length)
  let nextIdx = 0

  async function worker() {
    while (true) {
      const idx = nextIdx++
      if (idx >= items.length) return
      results[idx] = await fn(items[idx], idx)
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()))
  return results
}
