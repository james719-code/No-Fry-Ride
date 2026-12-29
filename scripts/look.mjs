// Takes screenshots of a page and exits, so a worker can see what it built.
//   node scripts/look.mjs / --full            whole landing page, desktop and phone
//   node scripts/look.mjs /?t=17 --wait 3000  first screen only
// Pictures go to .look/desktop.png and .look/phone.png.
import fs from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const url = args.find((a) => a.startsWith('/')) ?? '/'
const waitAt = args.indexOf('--wait')
const wait = waitAt >= 0 ? Number(args[waitAt + 1]) : 3500
setTimeout(() => process.exit(1), 60_000).unref()

const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch({ channel: 'msedge' })
fs.mkdirSync('.look', { recursive: true })
for (const [name, width, height] of [['desktop', 1280, 800], ['phone', 375, 812]]) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('pageerror', (e) => console.log(`${name} error: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && console.log(`${name} console: ${m.text()}`))
  await page.goto(base + url)
  await page.waitForTimeout(wait)
  if (args.includes('--full')) {
    // Scroll through once so lazy pictures load.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        scrollTo(0, y)
        await new Promise((r) => setTimeout(r, 120))
      }
      scrollTo(0, 0)
    })
    await page.waitForTimeout(400)
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  await page.screenshot({ path: `.look/${name}.png`, fullPage: args.includes('--full') })
  console.log(`.look/${name}.png saved, sideways overflow ${Math.max(0, overflow)} px`)
  await page.close()
}
await browser.close()
await server.close()
process.exit(0)
