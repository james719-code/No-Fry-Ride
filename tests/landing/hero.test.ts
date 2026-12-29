import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VEHICLES } from '../../src/core/vehicles'
import { HeroScene } from '../../src/landing/HeroScene'
import {
  MAYON_SILHOUETTE_PATH,
  MAYON_SILHOUETTE_VIEWBOX,
} from '../../src/landing/hero/mayonSilhouette'
import {
  DEFAULT_MINUTES,
  EXPOSURE_STEP_COLORS,
  MAX_MINUTES,
  MIN_MINUTES,
  evaluateBusDemo,
  exposureSeatColor,
  exposureStepIndex,
  formatTimeLabel,
  parseTimeQueryParam,
  skyPaletteForMinutes,
  sunDirectionThree,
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

describe('evaluateBusDemo (Naga, 21 March, VEHICLES.bus)', () => {
  it('evaluates every seat on the 11.4 m provincial bus (3 + 2 rows + back bench + driver)', () => {
    const state = evaluateBusDemo(DEFAULT_MINUTES, 'north')
    expect(state.seats).toHaveLength(VEHICLES.bus.seats.length)
    expect(state.leftSeats.length).toBeGreaterThan(state.rightSeats.length) // 3+2 layout
    expect(state.side).toBe('left')
    expect(state.leftAvg).toBeLessThan(state.rightAvg)
    expect(state.adviceLine).toBe('8 AM, driving north: sit on the left.')
  })

  it('flips recommendation cleanly between north/south and morning/afternoon, and says either side at noon', () => {
    expect(evaluateBusDemo(8 * 60, 'north').side).toBe('left')
    expect(evaluateBusDemo(8 * 60, 'south').side).toBe('right')
    expect(evaluateBusDemo(12 * 60, 'north').side).toBe('either')
    expect(evaluateBusDemo(12 * 60, 'south').side).toBe('either')
    expect(evaluateBusDemo(15 * 60, 'north').side).toBe('right')
    expect(evaluateBusDemo(15 * 60, 'south').side).toBe('left')
  })

  it('never recommends the sunny side, even when the sun is low', () => {
    for (let minutes = 6 * 60; minutes <= 18 * 60; minutes += 15) {
      if (Math.abs(minutes - 12 * 60) <= 45) continue // the sun changes sides around noon
      const morning = minutes < 12 * 60
      expect(evaluateBusDemo(minutes, 'north').side).not.toBe(morning ? 'right' : 'left')
      expect(evaluateBusDemo(minutes, 'south').side).not.toBe(morning ? 'left' : 'right')
    }
    expect(evaluateBusDemo(6 * 60 + 30, 'north').side).toBe('left')
    expect(evaluateBusDemo(17 * 60 + 15, 'north').side).toBe('both-sunny')
    expect(evaluateBusDemo(17 * 60 + 15, 'north').adviceLine).toContain('low sun reaches both sides.')
  })

  it('maps seat exposure cleanly onto the 5-step teal-to-orange scale', () => {
    expect(exposureStepIndex(0)).toBe(1)
    expect(exposureStepIndex(0.2)).toBe(2)
    expect(exposureStepIndex(1 / 3)).toBe(3)
    expect(exposureStepIndex(2 / 3)).toBe(4)
    expect(exposureStepIndex(1)).toBe(5)
    expect(exposureSeatColor(0)).toBe(EXPOSURE_STEP_COLORS[1])
    expect(exposureSeatColor(1)).toBe(EXPOSURE_STEP_COLORS[5])
  })

  it('converts vehicle-frame sun vector to Three.js world coordinates', () => {
    // Vehicle frame [right=1, forward=0, up=0] -> Three.js [right=1, up=0, -forward=0]
    expect(sunDirectionThree([1, 0, 0])).toEqual([1, 0, -0])
    // Vehicle frame [right=0, forward=1, up=0.5] -> Three.js [0, 0.5, -1]
    expect(sunDirectionThree([0, 1, 0.5])).toEqual([0, 0.5, -1])
  })

  it('parses ?t= hours query param for dawn, noon, and dusk inspection', () => {
    expect(parseTimeQueryParam('?t=6.5')).toBe(390)
    expect(parseTimeQueryParam('?t=12')).toBe(720)
    expect(parseTimeQueryParam('?t=17')).toBe(1020)
    expect(parseTimeQueryParam('?t=3')).toBe(MIN_MINUTES)
    expect(parseTimeQueryParam('?t=22')).toBe(MAX_MINUTES)
    expect(parseTimeQueryParam('')).toBeNull()
    expect(parseTimeQueryParam('?t=abc')).toBeNull()
  })

  it('formats whole and half hours cleanly', () => {
    expect(formatTimeLabel(6 * 60 + 30)).toBe('6:30 AM')
    expect(formatTimeLabel(8 * 60)).toBe('8 AM')
    expect(formatTimeLabel(12 * 60)).toBe('12 PM')
    expect(formatTimeLabel(17 * 60)).toBe('5 PM')
  })
})

describe('sky palette contrast across the full day', () => {
  it('keeps the sky-tinted scrim at least 4.5:1 against white text at every 15 minutes from 6 AM to 6 PM', () => {
    for (let m = MIN_MINUTES; m <= MAX_MINUTES; m += 15) {
      const sky = skyPaletteForMinutes(m)
      expect(contrastRatio('#FFFFFF', sky.scrimColor)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('transitions smoothly from peach dawn to blue day to gold/violet dusk', () => {
    expect(skyPaletteForMinutes(6 * 60 + 30).phase).toBe('dawn')
    expect(skyPaletteForMinutes(8 * 60).phase).toBe('morning')
    expect(skyPaletteForMinutes(12 * 60).phase).toBe('noon')
    expect(skyPaletteForMinutes(17 * 60).phase).toBe('sunset')
  })
})

describe('HeroScene SSR markup and fallback', () => {
  const html = renderToStaticMarkup(createElement(HeroScene))

  it('renders required copy, navigation, CTA, glass controls, and initial 8 AM advice line', () => {
    expect(html).toContain('No-Fry Ride')
    expect(html).toContain('aria-label="Site"')
    expect(html).toContain('href="#popular-trips"')
    expect(html).toContain('href="#how-it-works"')
    expect(html).toContain('href="/plan/"')
    expect(html).toContain('Sit on the shady side.')
    expect(html).toContain('Pick your trip in Bicol and see which seat stays out of the sun.')
    expect(html).toContain('Find my seat')
    expect(html).toContain('Move the sun')
    expect(html).toContain('Driving north')
    expect(html).toContain('Driving south')
    expect(html).toContain('8 AM, driving north: sit on the left.')
  })

  it('includes the Mayon DEM silhouette fallback SVG without SVG gradient defs', () => {
    expect(html).toContain(MAYON_SILHOUETTE_VIEWBOX)
    expect(html).toContain(MAYON_SILHOUETTE_PATH.slice(0, 32))
    expect(html).not.toContain('linearGradient')
    expect(html).not.toContain('radialGradient')
  })
})
