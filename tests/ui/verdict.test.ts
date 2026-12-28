import { describe, expect, it } from 'vitest'
import { formatTripError, formatVerdict } from '../../src/components/verdict'
import type { TripResult, Vehicle } from '../../src/core/types'

const TEST_VEHICLE: Vehicle = {
  id: 'bus',
  label: 'Bus',
  width: 2.5,
  length: 10,
  height: 2.2,
  openings: [],
  seats: [
    { id: 'D', label: 'Driver', x: -0.9, y: 4.2, facing: 0, isDriver: true },
    { id: '3A', label: 'Left window, row 3', x: -0.9, y: 1, facing: 0 },
    { id: '3D', label: 'Right window, row 3', x: 0.9, y: 1, facing: 0 },
  ],
}

describe('formatVerdict', () => {
  it('reports chosen seat sun minutes and recommends the best seat', () => {
    const result: TripResult = {
      roadMinutes: 42,
      bestSeatId: '3D',
      seatMatters: true,
      seats: [
        { seatId: 'D', sunMinutes: 20, weightedMinutes: 15, exposure: [] },
        { seatId: '3A', sunMinutes: 18, weightedMinutes: 14, exposure: [] },
        { seatId: '3D', sunMinutes: 4, weightedMinutes: 3, exposure: [] },
      ],
    }

    const verdict = formatVerdict(result, TEST_VEHICLE, '3A')
    expect(verdict).toEqual({
      kind: 'compare',
      primary: 'Left window, row 3: in the sun for 18 of 42 min.',
      secondary: 'Best seat: right window, row 3 (4 min).',
    })
  })

  it('confirms when the chosen seat is already the best seat', () => {
    const result: TripResult = {
      roadMinutes: 42,
      bestSeatId: '3D',
      seatMatters: true,
      seats: [
        { seatId: 'D', sunMinutes: 20, weightedMinutes: 15, exposure: [] },
        { seatId: '3A', sunMinutes: 18, weightedMinutes: 14, exposure: [] },
        { seatId: '3D', sunMinutes: 4, weightedMinutes: 3, exposure: [] },
      ],
    }

    const verdict = formatVerdict(result, TEST_VEHICLE, '3D')
    expect(verdict).toEqual({
      kind: 'best',
      primary: 'Right window, row 3: in the sun for 4 of 42 min.',
      secondary: 'Good pick. This is the shadiest seat.',
    })
  })

  it('states any seat works when seatMatters is false during daytime', () => {
    const result: TripResult = {
      roadMinutes: 42,
      bestSeatId: '3D',
      seatMatters: false,
      seats: [
        { seatId: 'D', sunMinutes: 12, weightedMinutes: 10, exposure: [] },
        { seatId: '3A', sunMinutes: 12, weightedMinutes: 10, exposure: [] },
        { seatId: '3D', sunMinutes: 11, weightedMinutes: 9.5, exposure: [] },
      ],
    }

    const verdict = formatVerdict(result, TEST_VEHICLE, '3A')
    expect(verdict).toEqual({
      kind: 'any',
      primary: 'Any seat works. The sun hits every seat about the same.',
      secondary: null,
    })
  })

  it('states no sun on this trip at night when no seat gets sun', () => {
    const result: TripResult = {
      roadMinutes: 42,
      bestSeatId: '3A',
      seatMatters: false,
      seats: [
        { seatId: 'D', sunMinutes: 0, weightedMinutes: 0, exposure: [] },
        { seatId: '3A', sunMinutes: 0, weightedMinutes: 0, exposure: [] },
        { seatId: '3D', sunMinutes: 0, weightedMinutes: 0, exposure: [] },
      ],
    }

    const verdict = formatVerdict(result, TEST_VEHICLE, '3A')
    expect(verdict).toEqual({
      kind: 'night',
      primary: 'No sun on this trip. Sit anywhere.',
      secondary: null,
    })
  })

  it('shows the best seat summary when no seat has been selected yet', () => {
    const result: TripResult = {
      roadMinutes: 42,
      bestSeatId: '3D',
      seatMatters: true,
      seats: [
        { seatId: 'D', sunMinutes: 20, weightedMinutes: 15, exposure: [] },
        { seatId: '3A', sunMinutes: 18, weightedMinutes: 14, exposure: [] },
        { seatId: '3D', sunMinutes: 4, weightedMinutes: 3, exposure: [] },
      ],
    }

    const verdict = formatVerdict(result, TEST_VEHICLE, null)
    expect(verdict).toEqual({
      kind: 'summary',
      primary: 'Best seat: right window, row 3 (4 min).',
      secondary: null,
    })
  })
})

describe('formatTripError', () => {
  it('returns the exact copy for every TripErrorCode', () => {
    expect(formatTripError('no-route')).toBe(
      'No road route between these places.',
    )
    expect(formatTripError('outside-bicol')).toBe(
      'Pick places inside the Bicol Region.',
    )
    expect(formatTripError('same-place')).toBe('Pick two different places.')
    expect(formatTripError('data-missing')).toBe(
      'The road map did not load. Reload the page to try again.',
    )
  })
})
