import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync, gunzipSync, gzipSync, zstdDecompressSync } from 'node:zlib'
import { Compression, FetchSource, PMTiles, SharedPromiseCache } from 'pmtiles'
import { packBundle, readBundle } from './lib/bundle.mjs'
import { createRegionIndex } from './lib/geo.mjs'
import { enumerateBicolTiles, runWithConcurrency, sortBundleNames } from './lib/tiles.mjs'

const MAX_CONCURRENCY = 12
const USER_AGENT = 'route-shade-map-build/1.0'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Node.js decompression function for PMTiles directories & non-gzip tiles.
 */
async function nodeDecompress(buf, compression) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  if (compression === Compression.None || compression === Compression.Unknown) {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  }
  let out
  if (compression === Compression.Gzip) {
    out = gunzipSync(bytes)
  } else if (compression === Compression.Brotli) {
    out = brotliDecompressSync(bytes)
  } else if (compression === Compression.Zstd && typeof zstdDecompressSync === 'function') {
    out = zstdDecompressSync(bytes)
  } else {
    throw new Error(`Unsupported PMTiles compression: ${compression}`)
  }
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)
}

/**
 * Pass-through tile "decompressor" that preserves raw gzip bytes directly from the archive,
 * or gzips uncompressed / re-gzips non-gzip tiles so every stored tile is gzip-encoded MVT.
 */
async function preserveGzipTile(buf, compression) {
  if (compression === Compression.Gzip) {
    return buf
  }
  const raw =
    compression === Compression.None
      ? new Uint8Array(buf)
      : new Uint8Array(await nodeDecompress(buf, compression))
  const gz = gzipSync(raw, { level: 6 })
  return gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength)
}

/**
 * Retrying wrapper around PMTiles FetchSource for slow or flaky connections.
 */
class RetryingFetchSource {
  constructor(url, maxRetries = 5) {
    this.inner = new FetchSource(url, new Headers({ 'User-Agent': USER_AGENT }))
    this.maxRetries = maxRetries
  }

  getKey() {
    return this.inner.getKey()
  }

  async getBytes(offset, length, signal, etag) {
    let lastErr = null
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await this.inner.getBytes(offset, length, signal, etag)
      } catch (err) {
        lastErr = err
        if (attempt < this.maxRetries) {
          const waitMs = Math.min(30_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 500)
          await sleep(waitMs)
        }
      }
    }
    throw lastErr
  }
}

/**
 * Open a remote (or custom Source) PMTiles archive configured to keep gzip tile bytes unchanged.
 * @param {string | object} urlOrSource
 */
export function openRawGzipPMTiles(urlOrSource) {
  const source = typeof urlOrSource === 'string' ? new RetryingFetchSource(urlOrSource) : urlOrSource
  const cache = new SharedPromiseCache(128, undefined, nodeDecompress)
  return new PMTiles(source, cache, preserveGzipTile)
}

/**
 * Build bundled vector tiles and `public/map/tiles.json` from a PMTiles URL (or injectable `fetchTile`).
 * Caches completed bundles in `data/raw/tiles/<sourceHash>/` so interrupted runs resume cleanly.
 */
export async function buildTiles({
  pmtilesUrl,
  fetchTile,
  provincesPath = path.resolve('data/source/provinces.geojson'),
  cacheBaseDir = path.resolve('data/raw/tiles'),
  outTilesDir = path.resolve('public/map/tiles'),
  manifestPath = path.resolve('public/map/tiles.json'),
  minZoom = 0,
  maxZoom = 15,
  concurrency = MAX_CONCURRENCY,
}) {
  if (!pmtilesUrl) {
    throw new Error('Usage: node data/build-tiles.mjs <pmtiles-url>')
  }

  const effectiveConcurrency = Math.max(1, Math.min(MAX_CONCURRENCY, concurrency))
  const t0 = performance.now()

  const provinces = JSON.parse(fs.readFileSync(provincesPath, 'utf8'))
  const regionIndex = createRegionIndex(provinces)
  const { tiles, byBundle } = enumerateBicolTiles(regionIndex, { minZoom, maxZoom })
  const bundleNames = sortBundleNames([...byBundle.keys()])

  let tileFetcher = fetchTile
  if (!tileFetcher) {
    const archive = openRawGzipPMTiles(pmtilesUrl)
    const header = await archive.getHeader()
    console.log(
      `PMTiles header: z${header.minZoom}-z${header.maxZoom}, tileType=${header.tileType}, tileCompression=${header.tileCompression}`,
    )
    tileFetcher = async (z, x, y) => {
      const res = await archive.getZxy(z, x, y)
      return res?.data ? new Uint8Array(res.data) : null
    }
  }

  const sourceHash = crypto.createHash('sha1').update(pmtilesUrl).digest('hex').slice(0, 12)
  const cacheDir = path.join(cacheBaseDir, sourceHash)
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.mkdirSync(outTilesDir, { recursive: true })

  console.log(
    `Vector tiles to fetch: ${tiles.length} candidate tiles across ${bundleNames.length} bundles (concurrency ${effectiveConcurrency})`,
  )

  const writtenBundles = []
  let totalBytes = 0
  let totalStoredTiles = 0
  let largestBundle = { name: '', bytes: 0 }
  let cachedBundles = 0
  let downloadedBytes = 0
  const dlStart = performance.now()

  for (let bIdx = 0; bIdx < bundleNames.length; bIdx++) {
    const name = bundleNames[bIdx]
    const cacheFile = path.join(cacheDir, `${name}.bin`)
    const outFile = path.join(outTilesDir, `${name}.bin`)

    let bundleBytes = null
    let tileCountInBundle = 0

    if (fs.existsSync(cacheFile)) {
      try {
        const cached = fs.readFileSync(cacheFile)
        const parsed = readBundle(cached)
        bundleBytes = cached
        tileCountInBundle = parsed.size
        cachedBundles++
      } catch {
        // Corrupt cache file; re-fetch bundle
      }
    }

    if (!bundleBytes) {
      const list = byBundle.get(name)
      const fetched = await runWithConcurrency(list, effectiveConcurrency, async (t) => {
        const data = await tileFetcher(t.z, t.x, t.y)
        return { key: `${t.z}/${t.x}/${t.y}`, data }
      })

      const entries = []
      for (const item of fetched) {
        if (item.data && item.data.byteLength > 0) {
          entries.push([item.key, item.data])
        }
      }

      tileCountInBundle = entries.length
      bundleBytes = packBundle(entries)
      downloadedBytes += bundleBytes.byteLength

      const tmpFile = `${cacheFile}.tmp`
      fs.writeFileSync(tmpFile, bundleBytes)
      fs.renameSync(tmpFile, cacheFile)
    }

    if (tileCountInBundle > 0) {
      fs.writeFileSync(outFile, bundleBytes)
      writtenBundles.push(name)
      totalBytes += bundleBytes.byteLength
      totalStoredTiles += tileCountInBundle
      if (bundleBytes.byteLength > largestBundle.bytes) {
        largestBundle = { name, bytes: bundleBytes.byteLength }
      }
    } else if (fs.existsSync(outFile)) {
      fs.unlinkSync(outFile)
    }

    if ((bIdx + 1) % 25 === 0 || bIdx === bundleNames.length - 1) {
      const elapsedS = Math.max(0.01, (performance.now() - dlStart) / 1000)
      const kbps = downloadedBytes / 1024 / elapsedS
      console.log(
        `[tiles] ${bIdx + 1}/${bundleNames.length} bundles (${cachedBundles} cached), ` +
          `${totalStoredTiles} tiles, ${(totalBytes / 1024 / 1024).toFixed(2)} MB` +
          (downloadedBytes > 0 ? ` (${kbps.toFixed(0)} KB/s)` : ''),
      )
    }
  }

  const manifest = {
    version: 1,
    minzoom: minZoom,
    maxzoom: maxZoom,
    source: pmtilesUrl,
    bundles: writtenBundles,
  }
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true })
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')

  const elapsedS = ((performance.now() - t0) / 1000).toFixed(2)
  console.log(
    `Tiles built in ${elapsedS}s: ${writtenBundles.length} bundles (${totalStoredTiles} tiles), ` +
      `total ${(totalBytes / 1024 / 1024).toFixed(2)} MB, ` +
      `largest ${largestBundle.name || 'none'} (${(largestBundle.bytes / 1024).toFixed(1)} KB)`,
  )

  return {
    bundleCount: writtenBundles.length,
    tileCount: totalStoredTiles,
    totalBytes,
    largestBundle,
    manifest,
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const url = process.argv[2]
  if (!url) {
    console.error('Usage: node data/build-tiles.mjs <pmtiles-url>')
    process.exit(1)
  }
  buildTiles({ pmtilesUrl: url }).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
