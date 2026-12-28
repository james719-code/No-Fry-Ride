import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

// Node allows 250 ms per address by default, which is too short for far-away servers.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000)

export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
export const USER_AGENT = 'route-shade-map-build/1.0'

export const BICOL_BOUNDS = {
  south: 11.55,
  west: 122.05,
  north: 14.65,
  east: 124.65,
}

/**
 * Split a bounding box into `cols x rows` sub-boxes (default 2 x 3 = 6 boxes).
 *
 * @param {{ south: number, west: number, north: number, east: number }} bounds
 * @param {number} [cols=2]
 * @param {number} [rows=3]
 * @returns {Array<{ index: number, south: number, west: number, north: number, east: number }>}
 */
export function splitBounds(bounds = BICOL_BOUNDS, cols = 2, rows = 3) {
  const boxes = []
  const dLng = (bounds.east - bounds.west) / cols
  const dLat = (bounds.north - bounds.south) / rows
  let index = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      boxes.push({
        index: index++,
        south: +(bounds.south + r * dLat).toFixed(5),
        west: +(bounds.west + c * dLng).toFixed(5),
        north: +(r === rows - 1 ? bounds.north : bounds.south + (r + 1) * dLat).toFixed(5),
        east: +(c === cols - 1 ? bounds.east : bounds.west + (c + 1) * dLng).toFixed(5),
      })
    }
  }
  return boxes
}

/**
 * Format a box as Overpass bbox string `south,west,north,east`.
 * @param {{ south: number, west: number, north: number, east: number }} box
 */
export function formatOverpassBbox(box) {
  return `${box.south},${box.west},${box.north},${box.east}`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Send one Overpass query with User-Agent, gzip acceptance, and backoff on 429/504/5xx.
 *
 * @param {string} query
 * @param {{ endpoint?: string, maxRetries?: number, baseDelayMs?: number, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string>} raw JSON string
 */
export async function queryOverpass(query, options = {}) {
  const endpoint = options.endpoint ?? process.env.OVERPASS_URL ?? OVERPASS_URL
  const maxRetries = options.maxRetries ?? 6
  const baseDelayMs = options.baseDelayMs ?? 5000
  const fetchImpl = options.fetchImpl ?? fetch

  let lastErr = null
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': USER_AGENT,
          'Accept-Encoding': 'gzip',
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(options.timeoutMs ?? 210_000),
      })

      if (res.status === 429 || res.status === 504 || res.status === 503 || res.status === 502) {
        const retryAfter = Number(res.headers.get('retry-after'))
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : Math.min(90_000, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 1500)
        if (attempt < maxRetries) {
          console.log(
            `  Overpass HTTP ${res.status}; backing off ${(waitMs / 1000).toFixed(1)}s (attempt ${attempt + 1}/${maxRetries})...`,
          )
          await sleep(waitMs)
          continue
        }
        throw new Error(`Overpass HTTP ${res.status} after ${maxRetries} retries`)
      }

      if (!res.ok) {
        const snippet = (await res.text()).slice(0, 300)
        throw new Error(`Overpass HTTP ${res.status}: ${snippet}`)
      }

      const text = await res.text()
      // Validate JSON before returning (Overpass occasionally returns HTML or XML remark on timeout)
      const parsed = JSON.parse(text)
      if (!Array.isArray(parsed.elements)) {
        throw new Error(`Overpass response missing elements array: ${text.slice(0, 200)}`)
      }
      // A remark means the query stopped early, so the elements may be incomplete.
      if (parsed.remark) {
        throw new Error(`Overpass remark: ${parsed.remark}`)
      }
      return text
    } catch (err) {
      lastErr = err
      const detail = err?.cause?.code ? `${err.message} (${err.cause.code})` : err.message
      if (attempt < maxRetries) {
        const waitMs = Math.min(90_000, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 1500)
        console.log(
          `  Overpass error (${detail}); retrying in ${(waitMs / 1000).toFixed(1)}s (attempt ${attempt + 1}/${maxRetries})...`,
        )
        await sleep(waitMs)
      }
    }
  }
  throw lastErr ?? new Error('Overpass query failed')
}

/**
 * Fetch Overpass boxes sequentially, caching each raw JSON reply (gzipped) in `cacheDir`
 * so interrupted downloads resume cleanly without re-fetching completed boxes.
 *
 * @param {object} config
 * @param {string} config.cacheDir
 * @param {Array<{ index: number, south: number, west: number, north: number, east: number }>} config.boxes
 * @param {(bbox: string, box: object) => string} config.buildQuery
 * @param {string} [config.label]
 * @param {number} [config.pauseMs=1500]
 * @param {string} [config.endpoint]
 * @returns {Promise<Array<{ elements: any[] }>>}
 */
export async function fetchOverpassBoxes({
  cacheDir,
  boxes,
  buildQuery,
  label = 'Overpass',
  pauseMs = 1500,
  endpoint,
}) {
  fs.mkdirSync(cacheDir, { recursive: true })
  const results = []
  let fetchedFromNetwork = false

  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i]
    const cacheFile = path.join(cacheDir, `box-${box.index}.json.gz`)
    const bboxStr = formatOverpassBbox(box)

    if (fs.existsSync(cacheFile)) {
      try {
        const raw = gunzipSync(fs.readFileSync(cacheFile)).toString('utf8')
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed.elements)) {
          console.log(
            `[${label}] box ${i + 1}/${boxes.length} (${bboxStr}): ${parsed.elements.length} elements (cached)`,
          )
          results.push(parsed)
          continue
        }
      } catch {
        console.log(`[${label}] box ${i + 1}/${boxes.length}: corrupt cache, re-fetching...`)
      }
    }

    if (fetchedFromNetwork && pauseMs > 0) {
      await sleep(pauseMs)
    }

    const t0 = performance.now()
    console.log(`[${label}] box ${i + 1}/${boxes.length} (${bboxStr}): fetching...`)
    const query = buildQuery(bboxStr, box)
    const text = await queryOverpass(query, { endpoint })
    const parsed = JSON.parse(text)

    // Atomic write via temp file + rename
    const tmpFile = `${cacheFile}.tmp`
    const gz = gzipSync(Buffer.from(text, 'utf8'), { level: 6 })
    fs.writeFileSync(tmpFile, gz)
    fs.renameSync(tmpFile, cacheFile)

    const elapsedS = ((performance.now() - t0) / 1000).toFixed(1)
    console.log(
      `[${label}] box ${i + 1}/${boxes.length}: ${parsed.elements.length} elements, ${(gz.byteLength / 1024).toFixed(1)} KB gz in ${elapsedS}s`,
    )
    results.push(parsed)
    fetchedFromNetwork = true
  }

  return results
}

/**
 * Deduplicate Overpass elements across multiple box responses by `type:id`.
 *
 * @param {Array<{ elements?: any[] }>} responses
 * @returns {any[]}
 */
export function deduplicateOverpassElements(responses) {
  const seen = new Map()
  for (const res of responses) {
    if (!res || !Array.isArray(res.elements)) continue
    for (const el of res.elements) {
      const key = `${el.type}:${el.id}`
      if (!seen.has(key)) {
        seen.set(key, el)
      } else {
        // Keep whichever entry carries fuller fields (e.g. tags/nodes/members/center)
        const prev = seen.get(key)
        if (!prev.tags && el.tags) prev.tags = el.tags
        if (!prev.nodes && el.nodes) prev.nodes = el.nodes
        if (!prev.members && el.members) prev.members = el.members
        if (!prev.center && el.center) prev.center = el.center
      }
    }
  }
  return [...seen.values()]
}
