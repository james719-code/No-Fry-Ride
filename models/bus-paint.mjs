// Draws the bus's paintwork atlas (2048 x 1536) for models/bus.py:  node models/bus-paint.mjs <out.png>
// Rows: right side, left side (170.67 px per metre, 0.3 m to 3.1 m up), then front and rear, then flat colours.
import { chromium } from '@playwright/test'

const M = 2048 / 12
const y = (z) => (3.1 - z) * M
const RED = '#C9202B', DEEP = '#8E1420', MANGO = '#F5B818', NAVY = '#14264F', WHITE = '#F7F5EF'

const side = (front) => {
  // Drawn with the front of the bus on the right; the left side is mirrored except for its lettering.
  const x = (m) => (m + 6) * M
  const wave = (a, b, c, d) => `M${x(6)} ${y(a)} L${x(2.2)} ${y(a)} C${x(-1)} ${y(a)} ${x(-2.6)} ${y(b)} ${x(-6)} ${y(c)} L${x(-6)} ${y(c - d)} C${x(-2.8)} ${y(b - d * 0.8)} ${x(-1)} ${y(a - d * 0.55)} ${x(2.2)} ${y(a - d * 0.5)} L${x(6)} ${y(a - d * 0.5)}Z`
  const seams = [1.95, 0.95, -0.05, -1.05, -2.0].map((m) => `<path d="M${x(m)} ${y(1.0)}V${y(0.44)}" stroke="#0A1430" stroke-width="2.5"/><rect x="${x(m) - 40}" y="${y(0.86)}" width="22" height="7" rx="3" fill="#AEB8C6"/>`).join('')
  const art = `<rect width="2048" height="480" fill="${WHITE}"/>
    <path d="${wave(1.5, 1.7, 2.75, 1.0)}" fill="${DEEP}"/>
    <path d="${wave(1.54, 1.8, 2.95, 0.72)}" fill="${RED}"/>
    <path d="${wave(1.2, 1.28, 1.9, 0.13)}" fill="${MANGO}"/>
    <rect y="${y(1.03)}" width="2048" height="${M}" fill="${NAVY}"/>
    <rect y="${y(1.03)}" width="2048" height="4" fill="#0A1430"/>
    ${seams}
    <path d="M0 ${y(2.76)}H2048" stroke="#C9CDD2" stroke-width="2"/>`
  const text = `<text x="${front === 1 ? x(1.2) : 2048 - x(1.2)}" y="${y(2.8)}" fill="${NAVY}" font-size="29" letter-spacing="5">NAGA – CARAMOAN</text>`
  return (front === 1 ? art : `<g transform="translate(2048 0) scale(-1 1)">${art}</g>`) + text
}
const end = (isFront) => `<rect width="444" height="480" fill="${WHITE}"/>
  <rect y="${y(1.54)}" width="444" height="${0.36 * M}" fill="${RED}"/><rect y="${y(1.2)}" width="444" height="${0.065 * M}" fill="${MANGO}"/>
  <rect y="${y(1.14)}" width="444" height="${0.12 * M}" fill="${DEEP}"/><rect y="${y(1.03)}" width="444" height="${M}" fill="${NAVY}"/>
  ${isFront ? '' : `<rect y="${y(2.95)}" width="444" height="${1.45 * M}" fill="${RED}"/>`}`
export const SWATCHES = ['#16181C', '#2A2F38', '#8D96A1', '#C2BAAC', '#4A5058', '#B3262F', '#EADFCB', '#E6B21E', '#C9A878', '#2F6FB0', '#B98A55', '#3F7A45', '#FF9A1F', '#D3131D', '#F7F5EF', '#E7E3D9']
const html = `<body style="margin:0"><svg width="2048" height="1536" xmlns="http://www.w3.org/2000/svg" font-family="Bahnschrift, 'Segoe UI', sans-serif" font-weight="700">
  <g>${side(1)}</g><g transform="translate(0 480)"><svg width="2048" height="480">${side(-1)}</svg></g>
  <g transform="translate(0 960)">${end(true)}</g><g transform="translate(500 960)">${end(false)}</g>
  <rect x="1000" y="960" width="600" height="110" fill="#10141B"/><text x="1300" y="1042" text-anchor="middle" fill="#FFD36B" font-size="82" letter-spacing="6">CARAMOAN</text>
  <rect x="1000" y="1100" width="300" height="100" fill="#F7F5EF"/><text x="1150" y="1170" text-anchor="middle" fill="#14264F" font-size="60">BICOL</text>
  ${SWATCHES.map((c, i) => `<rect x="${i * 128}" y="1440" width="128" height="96" fill="${c}"/>`).join('')}</svg>`
const b = await chromium.launch({ channel: 'msedge' })
const p = await b.newPage({ viewport: { width: 2048, height: 1536 } })
await p.setContent(html)
await p.screenshot({ path: process.argv[2] })
await b.close()
