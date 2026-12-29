import { formatFerryDuration } from '@/cabin/status'
import type { WalkInfo, WalkStep } from '@/core/api'
import { formatPhClockTime } from '@/hooks/usePlayback'

export const wholeMinutes = (minutes: number): number => Math.max(minutes > 0.2 ? 1 : 0, Math.round(minutes))

export function walkHeadline(walk: WalkInfo, isNight: boolean): { headline: string; detail: string; tone: 'shade' | 'sun' } {
  const total = Math.max(1, Math.round(walk.minutes))
  const sun = Math.min(total, wholeMinutes(walk.sunMinutes))
  const about = `About ${formatFerryDuration((total < 60 ? total : Math.round(total / 5) * 5) * 60)} on foot`
  if (isNight) return { headline: 'No sun on this walk.', detail: `${about}. The sun is down.`, tone: 'shade' }
  if (walk.shadeFailed) return { headline: `${about}.`, detail: 'The shade data did not load. Reload the page to try again.', tone: 'sun' }
  if (!walk.coverage) return { headline: `${about}.`, detail: 'We have no shade data for this walk, so bring an umbrella in case.', tone: 'sun' }
  const detail = `${about}, with ${sun} min in the sun.`
  if (sun <= total * 0.25) return { headline: 'Mostly shady walk.', detail, tone: 'shade' }
  if (sun <= total * 0.6) return { headline: 'Partly shady walk.', detail, tone: 'shade' }
  return { headline: 'Sunny walk. Bring an umbrella.', detail, tone: 'sun' }
}

/** Says what the shade is based on, and what is missing for this town. */
export function coverageNote({ coverage, shadeFailed }: Pick<WalkInfo, 'coverage' | 'shadeFailed'>): string {
  if (shadeFailed) return 'This is only the way along the roads. Shade could not be checked.'
  if (!coverage) {
    return 'Shade works when both places are in the same town, near its centre. This is only the way along the roads.'
  }
  const { town, buildings, heights, trees } = coverage
  const from = `Shade in ${town} is estimated from ${buildings.toLocaleString('en-US')} mapped buildings${trees ? ' and satellite tree heights' : ''}.`
  const gaps: string[] = []
  if (!trees) gaps.push('There is no tree data for this town.')
  if (heights < 0.5) gaps.push('Most building heights are missing, so those count as one storey.')
  return [from, ...gaps, 'Awnings and new buildings are not included.'].join(' ')
}

export function coolerNote(walk: WalkInfo): string | null {
  if (!walk.cooler) return null
  const sun = wholeMinutes(walk.cooler.sunMinutes)
  return `At ${formatPhClockTime(walk.cooler.departMs)} it would be ${sun === 0 ? 'almost all shade' : `about ${sun} min in the sun`}.`
}

export function stepText({ street, side }: WalkStep): string {
  const where = street || 'the street'
  if (side === 'either') return street ? `Along ${street}, either side` : 'Either side of the street'
  return `${side === 'left' ? 'Left' : 'Right'} side of ${where}`
}

export function distanceText(metres: number): string {
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(metres / 10) * 10)} m`
}
