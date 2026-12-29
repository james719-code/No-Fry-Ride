import fs from 'node:fs'
import { gzipSync } from 'node:zlib'

/**
 * Collects the public, timestamped GPS tracks that OpenStreetMap users shared over Bicol.
 * Only position and time are kept: names, descriptions and links are dropped.
 * Output: data/raw/gps/{cell}.json.gz, a list of tracks, each a list of [lng, lat, seconds].
 */
const OUT = 'data/raw/gps'
const CELL = 0.2
const PER_PAGE = 5000
const MAX_PAGES = 60
const AREA = { west: 122.3, east: 124.5, south: 11.7, north: 14.5 }

const roads = new Set() // only ask about cells that have towns
for (const [, , , lng, lat] of JSON.parse(fs.readFileSync('public/map/places.json', 'utf8'))) {
  roads.add(`${Math.floor((lng - AREA.west) / CELL)}_${Math.floor((lat - AREA.south) / CELL)}`)
}

async function page(bbox, number) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`https://api.openstreetmap.org/api/0.6/trackpoints?bbox=${bbox}&page=${number}`, {
        headers: { 'User-Agent': 'bicol-road-speed-study/1.0' },
        signal: AbortSignal.timeout(60_000),
      })
      if (!response.ok) throw new Error(String(response.status))
      return await response.text()
    } catch (error) {
      if (attempt === 3) throw error
      await new Promise((done) => setTimeout(done, 3000 * 2 ** attempt))
    }
  }
}

fs.mkdirSync(OUT, { recursive: true })
const queue = [...roads].filter((cell) => !fs.existsSync(`${OUT}/${cell}.json.gz`))
console.log(`${queue.length} of ${roads.size} cells to fetch`)
let total = 0
const failed = []
const worker = async () => {
  for (let cell = queue.shift(); cell; cell = queue.shift()) {
    const [i, j] = cell.split('_').map(Number)
    const west = AREA.west + i * CELL
    const south = AREA.south + j * CELL
    const bbox = [west, south, west + CELL, south + CELL].map((v) => v.toFixed(4)).join(',')
    const tracks = []
    try {
      for (let number = 0; number < MAX_PAGES; number++) {
        const text = await page(bbox, number)
        let found = 0
        for (const part of text.split('<trkseg>').slice(1)) {
          const track = []
          for (const [, attributes, inside] of part.matchAll(/<trkpt ([^>]*?)(?:\/>|>(.*?)<\/trkpt>)/gs)) {
            found++
            const time = inside?.match(/<time>(.*?)<\/time>/)?.[1]
            if (!time) continue
            track.push([+attributes.match(/lon="(.*?)"/)[1], +attributes.match(/lat="(.*?)"/)[1], Date.parse(time) / 1000])
          }
          if (track.length > 1) tracks.push(track)
        }
        if (found < PER_PAGE) break
        if (number === MAX_PAGES - 1) console.log(`${cell} has more than ${MAX_PAGES} pages`)
      }
      fs.writeFileSync(`${OUT}/${cell}.json.gz`, gzipSync(JSON.stringify(tracks)))
      const points = tracks.reduce((sum, t) => sum + t.length, 0)
      total += points
      if (points) console.log(cell, bbox, points)
    } catch (error) {
      failed.push(cell)
      console.log(cell, 'failed', error.message)
    }
  }
}
await Promise.all([worker(), worker()])
console.log(`done: ${total} timed points, failed: ${failed.join(' ') || 'none'}`)
