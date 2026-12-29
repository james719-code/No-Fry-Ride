import fs from 'node:fs'

/** Lists the Google Open Buildings 2.5D (2023) height files over Bicol, for data/walk/pull.py. */
const BUCKET = 'open-buildings-temporal-data'
// Bicol in UTM 51N (central meridian 123 E), in metres
const AREA = { west: 394_000, east: 682_000, south: 1_277_000, north: 1_621_000 }

const json = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.json()
}

const manifests = []
let page = ''
do {
  const list = await json(
    `https://storage.googleapis.com/storage/v1/b/${BUCKET}/o?prefix=v1/manifests/&maxResults=1000&fields=items(name),nextPageToken${page && `&pageToken=${page}`}`,
  )
  manifests.push(...list.items.map((item) => item.name).filter((name) => name.includes('EPSG_32651_2023')))
  page = list.nextPageToken ?? ''
} while (page)

const tiles = []
for (const name of manifests) {
  const manifest = await json(`https://storage.googleapis.com/${BUCKET}/${name}`)
  for (const source of manifest.tilesets.flatMap((set) => set.sources)) {
    const { translateX: x, translateY: y, scaleX, scaleY } = source.affineTransform
    const w = source.dimensions.width * scaleX
    const h = source.dimensions.height * -scaleY
    if (x < AREA.east && x + w > AREA.west && y > AREA.south && y - h < AREA.north) {
      tiles.push({ url: (manifest.uriPrefix + source.uris[0]).replace('gs://', 'https://storage.googleapis.com/'), x, y, w, h })
    }
  }
}
fs.mkdirSync('data/raw/open-buildings', { recursive: true })
fs.writeFileSync('data/raw/open-buildings/tiles.json', JSON.stringify(tiles))
console.log(`${tiles.length} height files cover Bicol`)
