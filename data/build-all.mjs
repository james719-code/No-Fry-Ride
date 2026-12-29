import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPlaces } from './build-places.mjs'
import { buildRoadHeights } from './build-road-heights.mjs'
import { buildRoads } from './build-roads.mjs'
import { buildTerrain } from './build-terrain.mjs'
import { buildTiles } from './build-tiles.mjs'

async function runStep(name, fn) {
  console.log(`\n=== ${name} ===`)
  const t0 = performance.now()
  const result = await fn()
  const elapsedS = ((performance.now() - t0) / 1000).toFixed(2)
  console.log(`--- ${name} finished in ${elapsedS}s ---`)
  return { name, elapsedS: Number(elapsedS), result }
}

export async function buildAll(pmtilesUrl) {
  const totalStart = performance.now()
  const timings = []

  timings.push(await runStep('Terrain (Copernicus + bicol.glb -> PNG tiles)', () => buildTerrain()))

  if (pmtilesUrl) {
    timings.push(
      await runStep('Vector tiles (PMTiles -> bundles)', () => buildTiles({ pmtilesUrl })),
    )
  } else {
    console.log('\n=== Vector tiles ===')
    console.log('Skipped: pass a Protomaps PMTiles URL (or set PMTILES_URL) to build vector tiles.')
  }

  timings.push(await runStep('Roads (Overpass -> roads.bin)', () => buildRoads()))
  timings.push(await runStep('Road heights (Copernicus -> road-heights.bin)', () => buildRoadHeights()))
  timings.push(await runStep('Places (source + Overpass -> places.json)', () => buildPlaces()))

  const totalS = ((performance.now() - totalStart) / 1000).toFixed(2)
  console.log('\n=== Build Summary ===')
  for (const t of timings) {
    console.log(`  ${t.name}: ${t.elapsedS.toFixed(2)}s`)
  }
  console.log(`  Total: ${totalS}s`)
  return { timings, totalS: Number(totalS) }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const url = process.argv[2] ?? process.env.PMTILES_URL
  buildAll(url).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
