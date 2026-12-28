import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tilesInBounds } from './lib/geo.mjs'
import {
  createTerrainSampler,
  parseGlbTerrain,
  removeIsolatedSpikes,
  renderTerrainTile,
} from './lib/terrain.mjs'

const MIN_ZOOM = 5
const MAX_ZOOM = 10
const TILE_SIZE = 256

/**
 * Build Terrarium-encoded PNG terrain tiles (z5..z10) from `bicol.glb`.
 *
 * @param {{ glbPath?: string, outDir?: string, minZoom?: number, maxZoom?: number }} [options]
 */
export function buildTerrain(options = {}) {
  const glbPath = options.glbPath ?? path.resolve('data/source/bicol.glb')
  const outDir = options.outDir ?? path.resolve('public/map/terrain')
  const minZoom = options.minZoom ?? MIN_ZOOM
  const maxZoom = options.maxZoom ?? MAX_ZOOM

  const t0 = performance.now()
  const glb = fs.readFileSync(glbPath)
  const rawMesh = parseGlbTerrain(glb)
  const { heights, removedCount } = removeIsolatedSpikes(rawMesh.heights, rawMesh.indices)
  const sampler = createTerrainSampler({
    lngs: rawMesh.lngs,
    lats: rawMesh.lats,
    heights,
    indices: rawMesh.indices,
  })

  const detailBounds = rawMesh.extras.detailBounds
  let tileCount = 0
  let totalBytes = 0
  let peak = { height: 0, lng: 0, lat: 0, zoom: 0 }

  for (let z = minZoom; z <= maxZoom; z++) {
    const tiles = tilesInBounds(detailBounds, z)
    for (const { x, y } of tiles) {
      const rendered = renderTerrainTile(sampler, z, x, y, TILE_SIZE)
      const tileDir = path.join(outDir, String(z), String(x))
      fs.mkdirSync(tileDir, { recursive: true })
      const filePath = path.join(tileDir, `${y}.png`)
      fs.writeFileSync(filePath, rendered.png)

      tileCount++
      totalBytes += rendered.png.byteLength

      // Track highest point within detailBounds (using finest zoom when tied/higher)
      if (
        rendered.maxHeight > peak.height &&
        rendered.maxLng >= detailBounds.west &&
        rendered.maxLng <= detailBounds.east &&
        rendered.maxLat >= detailBounds.south &&
        rendered.maxLat <= detailBounds.north
      ) {
        peak = { height: rendered.maxHeight, lng: rendered.maxLng, lat: rendered.maxLat, zoom: z }
      }
    }
  }

  const elapsedS = ((performance.now() - t0) / 1000).toFixed(2)
  console.log(
    `Terrain built: ${tileCount} tiles (z${minZoom}-z${maxZoom}), ${(totalBytes / 1024 / 1024).toFixed(2)} MB, removed ${removedCount} isolated spikes in ${elapsedS}s`,
  )
  console.log(
    `Highest point: ${peak.height.toFixed(1)} m at (${peak.lng.toFixed(4)}, ${peak.lat.toFixed(4)}) [z${peak.zoom}]`,
  )

  return { tileCount, totalBytes, removedCount, peak }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  buildTerrain()
}
