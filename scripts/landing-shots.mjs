// Captures the landing page's pictures from the real planner. Needs the dev server:
//   node scripts/landing-shots.mjs [http://localhost:5273]
import fs from 'node:fs'
import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://localhost:5273'
const out = 'public/landing'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge' })
const depart = '08:00'

async function webp(page, png, name, quality = 0.82) {
  const data = await page.evaluate(async ([src, q]) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
    c.getContext('2d').drawImage(img, 0, 0)
    return c.toDataURL('image/webp', q)
  }, [`data:image/png;base64,${png.toString('base64')}`, quality])
  fs.writeFileSync(`${out}/${name}.webp`, Buffer.from(data.split(',')[1], 'base64'))
  console.log(name, Math.round(fs.statSync(`${out}/${name}.webp`).size / 1024) + ' KB')
}

async function open(from, to, vehicle, viewport, css, time = depart) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1.5, colorScheme: 'light' })
  await page.goto(`${base}/plan/?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&vehicle=${vehicle}`)
  await page.getByText(/^About .*estimated/).waitFor()
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.locator('input[type=time]').fill(time)
  await page.getByRole('button', { name: 'Done' }).click()
  await page.addStyleTag({ content: css })
  return page
}

const mapOnly = `aside,[aria-label="Trip playback timeline"],[data-slot=map]>div:not(:first-child),.maplibregl-control-container{display:none!important}main{width:100%!important}`
const trips = [
  ['naga-legazpi', 'Naga City', 'Legazpi City', 'bus'],
  ['daet-naga', 'Daet', 'Naga City', 'van'],
  ['legazpi-sorsogon', 'Legazpi City', 'Sorsogon City', 'jeepney'],
  ['naga-caramoan', 'Naga City', 'Caramoan', 'bus'],
]
await Promise.all([
  ...trips.map(async ([id, from, to, vehicle]) => {
    const page = await open(from, to, vehicle, { width: 1000, height: 620 }, mapOnly)
    await page.waitForTimeout(7000)
    await webp(page, await page.locator('main').screenshot(), `trip-${id}`)
    await page.close()
  }),
  (async () => {
    const page = await open('Naga City', 'Caramoan', 'bus', { width: 1280, height: 900 },
      `aside{width:1000px!important}main{display:none!important}[aria-label="Inside the bus"]>div:last-child{height:640px!important}`, '09:00')
    await page.getByLabel(/^Row 5, left aisle/).first().click()
    await page.waitForTimeout(3500)
    const stage = page.getByRole('region', { name: 'Inside the bus' }).locator('canvas')
    await webp(page, await stage.screenshot(), 'inside-bus')
    const seats = page.getByRole('region', { name: 'Provincial Bus seat map' }).locator('svg').first()
    await webp(page, await seats.screenshot(), 'seat-map')
    await page.close()
  })(),
])
await browser.close()
