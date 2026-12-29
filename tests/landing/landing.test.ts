import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import municipalities from '../../data/source/municipalities.json'
import places from '../../data/source/places.json'
import Landing from '../../src/landing/Landing'
import { POPULAR_TRIPS, buildTripUrl } from '../../src/landing/popularTrips'
import {
  MAX_MINUTES,
  MIN_MINUTES,
  evaluateBusDemo,
  formatTimeLabel,
  skyPaletteForMinutes,
} from '../../src/landing/sunModel'

function relativeLuminance(hex: string): number {
  const channels = hex
    .slice(1)
    .match(/../g)!
    .map((pair) => {
      const c = parseInt(pair, 16) / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrastRatio(a: string, b: string): number {
  const l1 = Math.max(relativeLuminance(a), relativeLuminance(b))
  const l2 = Math.min(relativeLuminance(a), relativeLuminance(b))
  return (l1 + 0.05) / (l2 + 0.05)
}

describe('evaluateBusDemo advice line (Naga, 21 March)', () => {
  it('recommends the left side at 8 AM driving north', () => {
    const state = evaluateBusDemo(8 * 60, 'north')
    expect(state.side).toBe('left')
    expect(state.leftAvg).toBeLessThan(state.rightAvg)
    expect(state.adviceLine).toBe('8 AM, driving north: sit on the left.')
  })

  it('recommends the right side at 8 AM driving south', () => {
    const state = evaluateBusDemo(8 * 60, 'south')
    expect(state.side).toBe('right')
    expect(state.rightAvg).toBeLessThan(state.leftAvg)
    expect(state.adviceLine).toBe('8 AM, driving south: sit on the right.')
  })

  it('says either side at noon regardless of direction', () => {
    const north = evaluateBusDemo(12 * 60, 'north')
    const south = evaluateBusDemo(12 * 60, 'south')
    expect(north.side).toBe('either')
    expect(south.side).toBe('either')
    expect(north.adviceLine).toBe('12 PM, driving north: either side.')
    expect(south.adviceLine).toBe('12 PM, driving south: either side.')
  })

  it('flips sides in the afternoon (3 PM)', () => {
    expect(evaluateBusDemo(15 * 60, 'north').side).toBe('right')
    expect(evaluateBusDemo(15 * 60, 'south').side).toBe('left')
  })

  it('computes bounded seat exposure for all passenger seats across 6 AM to 6 PM', () => {
    for (let m = MIN_MINUTES; m <= MAX_MINUTES; m += 30) {
      for (const dir of ['north', 'south'] as const) {
        const state = evaluateBusDemo(m, dir)
        expect(state.leftSeats.length).toBeGreaterThan(0)
        expect(state.rightSeats.length).toBeGreaterThan(0)
        for (const s of [...state.leftSeats, ...state.rightSeats]) {
          expect(s.exposure).toBeGreaterThanOrEqual(0)
          expect(s.exposure).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('formats whole hours and half hours cleanly', () => {
    expect(formatTimeLabel(6 * 60)).toBe('6 AM')
    expect(formatTimeLabel(8 * 60 + 30)).toBe('8:30 AM')
    expect(formatTimeLabel(12 * 60)).toBe('12 PM')
    expect(formatTimeLabel(18 * 60)).toBe('6 PM')
  })
})

describe('sky band contrast', () => {
  it('keeps hero sky scrim at least 4.5:1 against white text across the whole day', () => {
    const white = '#FFFFFF'
    for (let m = MIN_MINUTES; m <= MAX_MINUTES; m += 15) {
      const sky = skyPaletteForMinutes(m)
      expect(contrastRatio(white, sky.scrimColor)).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('popular trip ticket links', () => {
  const knownNames = new Set([
    ...places.map((p) => p.name),
    ...municipalities.map((m) => m.name),
  ])

  it('builds the four expected URL-encoded /plan/ links', () => {
    const urls = POPULAR_TRIPS.map((trip) => buildTripUrl(trip))
    expect(urls).toEqual([
      '/plan/?from=Naga%20City&to=Legazpi%20City&vehicle=bus',
      '/plan/?from=Daet&to=Naga%20City&vehicle=van',
      '/plan/?from=Legazpi%20City&to=Sorsogon%20City&vehicle=jeepney',
      '/plan/?from=Naga%20City&to=Caramoan&vehicle=bus',
    ])
  })

  it('uses place names exactly as listed in places.json and municipalities.json', () => {
    for (const trip of POPULAR_TRIPS) {
      expect(knownNames.has(trip.from)).toBe(true)
      expect(knownNames.has(trip.to)).toBe(true)

      const parsed = new URL(buildTripUrl(trip), 'https://example.test')
      expect(parsed.pathname).toBe('/plan/')
      expect(parsed.searchParams.get('from')).toBe(trip.from)
      expect(parsed.searchParams.get('to')).toBe(trip.to)
      expect(parsed.searchParams.get('vehicle')).toBe(trip.vehicle)
    }
  })
})

describe('Landing page markup', () => {
  const html = renderToStaticMarkup(createElement(Landing))

  it('renders the hero copy, CTA link, and initial 8 AM advice line', () => {
    expect(html).toContain('Sit on the shady side.')
    expect(html).toContain(
      'Pick your trip in Bicol and see which seat stays out of the sun.',
    )
    expect(html).toContain('href="/plan/"')
    expect(html).toContain('Find my seat')
    expect(html).toContain('8 AM, driving north: sit on the left.')
  })

  it('renders all four encoded trip links with real map images and no prices or travel times', () => {
    for (const trip of POPULAR_TRIPS) {
      const encodedHref = buildTripUrl(trip).replaceAll('&', '&amp;')
      expect(html).toContain(`href="${encodedHref}"`)
      expect(html).toContain(`src="${trip.image}"`)
    }
    expect(html).not.toMatch(/₱|PHP|\b\d+\s*(?:hr|hrs|hour|hours|min|mins)\b/i)
  })

  it('renders how it works with real product visuals and the Naga sun path chart', () => {
    expect(html).toContain('Your route on real roads')
    expect(html).toContain('position minute by minute')
    expect(html).toContain('Your seat and its windows')

    expect(html).toContain('21 March')
    expect(html).toContain('21 December')
    expect(html).toContain('/landing/inside-bus.webp')
    expect(html).toContain('/landing/seat-map.webp')
  })

  it('renders good to know, closing band, and required map credits', () => {
    expect(html).toContain('Bicol only')
    expect(html).toContain('clouds, shade from buildings, trees or small hills, window tint, or live traffic')
    expect(html).toContain('Travel times are estimates')
    expect(html).toContain('Nothing you type leaves your device.')

    expect(html).toContain('Know your seat before you board.')

    expect(html).toContain('OpenStreetMap contributors')
    expect(html).toContain('Protomaps')
    expect(html).toContain('Mapzen/USGS/NOAA terrain')
    expect(html).toContain('geoBoundaries')
  })

  it('loads all landing product pictures lazily with explicit dimensions', () => {
    const imgTags = html.match(/<img\b[^>]*>/g) ?? []
    expect(imgTags.length).toBeGreaterThanOrEqual(7)
    for (const tag of imgTags) {
      expect(tag).toContain('loading="lazy"')
      expect(tag).toMatch(/\bwidth="\d+"/)
      expect(tag).toMatch(/\bheight="\d+"/)
      expect(tag).toMatch(/\balt="[^"]+"/)
    }
  })
})
