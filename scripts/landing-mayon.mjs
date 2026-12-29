// Cuts Mayon out of the app's terrain tiles: 192 x 192 heights in metres (Uint16, north row first),
// covering 26 km around the summit, for the landing page's 3D scene.
import fs from 'node:fs'
import { chromium } from '@playwright/test'

const SIZE = 192
const HALF_KM = 13
const [LNG, LAT] = [123.6857, 13.2572]
const Z = 10
const n = 2 ** Z * 256
const px = (lng) => ((lng + 180) / 360) * n
const py = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n
const ext = fs.readdirSync(`public/map/terrain/${Z}/${Math.floor(px(LNG) / 256)}`)[0].split('.').pop()

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage()
const cache = new Map()
async function tile(x, y) {
  const key = `${x}/${y}`
  if (!cache.has(key)) {
    const src = `data:image/${ext};base64,${fs.readFileSync(`public/map/terrain/${Z}/${key}.${ext}`, 'base64')}`
    cache.set(key, await page.evaluate(async (s) => {
      const img = new Image(); img.src = s; await img.decode()
      const c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 })
      const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, 256, 256).data
      return Array.from({ length: 65536 }, (_, i) => d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768)
    }, src))
  }
  return cache.get(key)
}
const at = async (x, y) => (await tile(x >> 8, y >> 8))[(y & 255) * 256 + (x & 255)]
const out = new Uint16Array(SIZE * SIZE)
let max = 0
for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
  const e = (c / (SIZE - 1) * 2 - 1) * HALF_KM, s = (r / (SIZE - 1) * 2 - 1) * HALF_KM
  const x = px(LNG + e / (111.32 * Math.cos((LAT * Math.PI) / 180))) - 0.5, y = py(LAT - s / 110.57) - 0.5
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0
  const h = (await at(x0, y0)) * (1 - fx) * (1 - fy) + (await at(x0 + 1, y0)) * fx * (1 - fy) + (await at(x0, y0 + 1)) * (1 - fx) * fy + (await at(x0 + 1, y0 + 1)) * fx * fy
  out[r * SIZE + c] = Math.max(0, Math.round(h)); max = Math.max(max, h)
}
await browser.close()
fs.writeFileSync('public/landing/mayon.bin', Buffer.from(out.buffer))
console.log(`public/landing/mayon.bin ${out.byteLength / 1024} KB, summit ${Math.round(max)} m`)
let pic = ''; for (let r = 4; r < SIZE; r += 16) { for (let c = 0; c < SIZE; c += 6) pic += ' .:-=+*#%@'[Math.min(9, Math.floor(out[r * SIZE + c] / 230))]; pic += '\n' } console.log(pic)
