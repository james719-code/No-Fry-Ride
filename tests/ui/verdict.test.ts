import { describe, expect, it } from 'vitest'
import { formatTripError, seatAdvice } from '../../src/components/verdict'
import type { SeatResult, TripResult, Vehicle } from '../../src/core/types'
import { VEHICLES } from '../../src/core/vehicles'

function makeBusResult(
  roadMinutes: number,
  perSeat: (seatId: string, x: number, y: number) => { sun: number; weighted: number },
  seatMatters = true,
): TripResult {
  const bus = VEHICLES.bus
  const seats: SeatResult[] = bus.seats.map((seat) => {
    const { sun, weighted } = perSeat(seat.id, seat.x, seat.y)
    return {
      seatId: seat.id,
      sunMinutes: sun,
      weightedMinutes: weighted,
      exposure: [],
    }
  })

  const passengerSeats = seats.filter(
    (entry) => !bus.seats.find((s) => s.id === entry.seatId)?.isDriver,
  )
  const bestSeatId = passengerSeats.reduce((best, cur) =>
    cur.weightedMinutes < best.weightedMinutes ? cur : best,
  ).seatId

  return { seats, roadMinutes, bestSeatId, seatMatters }
}

describe('seatAdvice', () => {
  it('advises sitting on the right for a bus with a sunny left side and non-zero shade minutes', () => {
    const result = makeBusResult(118, (seatId, x) => {
      if (x < -0.2) return { sun: 52, weighted: 44 }
      if (seatId === '1D' || seatId === '1E' || seatId === '2D' || seatId === '2E') {
        return { sun: 28, weighted: 22 }
      }
      if (seatId === '3D' || seatId === '3E' || seatId === '4D' || seatId === '4E') {
        return { sun: 22, weighted: 17 }
      }
      if (x > 0.2) return { sun: 12, weighted: 8 }
      return { sun: 24, weighted: 18 }
    })

    const advice = seatAdvice(result, VEHICLES.bus)
    expect(advice.headline).toBe('Sit on the right.')
    expect(advice.detail).toBe(
      'Best from row 5 back. About 12 of 118 min in the sun.',
    )
    expect(advice.tone).toBe('shade')
    expect(advice.side).toBe('right')
    // Every good seat on rows 5..11 right side is included
    expect(advice.goodSeatIds).toContain('5E')
    expect(advice.goodSeatIds).toContain('11F')
    expect(advice.goodSeatIds).not.toContain('2A')
    expect(advice.detail).not.toContain('(0 min)')
  })

  it('does not promise shade at the left window when only that column is sunny', () => {
    const windowX = Math.min(...VEHICLES.bus.seats.map((seat) => seat.x))
    const result = makeBusResult(121, (seatId, x) => {
      const row = Number(/^(\d+)/.exec(seatId)?.[1])
      if (row < 4) return { sun: 90, weighted: 60 }
      return x < windowX + 0.05 ? { sun: 29, weighted: 6 } : { sun: 0, weighted: 0 }
    })
    const advice = seatAdvice(result, VEHICLES.bus)
    expect(advice.headline).toBe('Sit near the back.')
    expect(advice.detail).toBe('Best from row 4 back, but not by the left window. No sun on this trip.')
  })

  it('says so when even the best side is sunny for most of the trip', () => {
    const result = makeBusResult(35, (_id, x) =>
      x < -0.2 ? { sun: 34, weighted: 20 } : { sun: 35, weighted: 33 },
    )
    const advice = seatAdvice(result, VEHICLES.bus)
    expect(advice.headline).toBe('Sunny in every seat.')
    expect(advice.detail).toBe(
      'The left side gets a little less. Even the best seat gets about 34 of 35 min.',
    )
    expect(advice.tone).toBe('sun')
  })

  it('handles a bus with many seats tied at zero sun without printing (0 min)', () => {
    const result = makeBusResult(118, (seatId, x) => {
      if (x < -0.2) return { sun: 48, weighted: 40 }
      const rowMatch = /^(\d+)/.exec(seatId)
      const row = rowMatch ? Number(rowMatch[1]) : 1
      if (x > 0.2 && row >= 5) return { sun: 0, weighted: 0 }
      if (x > 0.2) return { sun: 14, weighted: 10 }
      return { sun: 20, weighted: 14 }
    })

    const advice = seatAdvice(result, VEHICLES.bus)
    expect(advice.headline).toBe('Sit on the right.')
    expect(advice.detail).toBe('Best from row 5 back. No sun on this trip.')
    expect(advice.tone).toBe('shade')
    expect(advice.goodSeatIds.length).toBeGreaterThanOrEqual(14)
    expect(advice.headline).not.toContain('(0 min)')
    expect(advice.detail).not.toContain('(0 min)')
  })

  it('advises sitting on the left when the right side gets the sun', () => {
    const result = makeBusResult(60, (_seatId, x) => {
      if (x > 0.2) return { sun: 35, weighted: 28 }
      if (x < -0.2) return { sun: 6, weighted: 4 }
      return { sun: 18, weighted: 14 }
    })

    const advice = seatAdvice(result, VEHICLES.bus)
    expect(advice.headline).toBe('Sit on the left.')
    expect(advice.side).toBe('left')
    expect(advice.tone).toBe('shade')
  })

  it('compares front third and back third when left and right are symmetric', () => {
    // Low sun straight ahead through the windscreen: left and right get equal sun,
    // front rows get heavy sun, back rows stay shaded.
    const result = makeBusResult(90, (_seatId, _x, y) => {
      if (y > 1.0) return { sun: 45, weighted: 36 }
      if (y > -1.5) return { sun: 20, weighted: 15 }
      return { sun: 4, weighted: 2 }
    })

    const advice = seatAdvice(result, VEHICLES.bus)
    expect(advice.headline).toBe('Sit near the back.')
    expect(advice.side).toBe('back')
    expect(advice.tone).toBe('shade')
    expect(advice.detail).toContain('About 4 of 90 min in the sun.')
  })

  it('advises sitting near the front when the back gets more sun', () => {
    const result = makeBusResult(90, (_seatId, _x, y) => {
      if (y < -1.5) return { sun: 50, weighted: 40 }
      if (y < 1.0) return { sun: 20, weighted: 15 }
      return { sun: 3, weighted: 2 }
    })

    const advice = seatAdvice(result, VEHICLES.bus)
    expect(advice.headline).toBe('Sit near the front.')
    expect(advice.side).toBe('front')
    expect(advice.tone).toBe('shade')
    // Names up to two good seats preferring windows on the front
    expect(advice.detail).toContain('Row 1, left window')
  })

  it('falls back to the best seat label when neither side nor front/back differs by 5%', () => {
    const car: Vehicle = VEHICLES.car
    const result: TripResult = {
      roadMinutes: 100,
      bestSeatId: '2B',
      seatMatters: true,
      seats: [
        { seatId: '1A', sunMinutes: 30, weightedMinutes: 20, exposure: [] },
        { seatId: '1B', sunMinutes: 25, weightedMinutes: 18, exposure: [] },
        { seatId: '2A', sunMinutes: 26, weightedMinutes: 20, exposure: [] },
        { seatId: '2B', sunMinutes: 10, weightedMinutes: 8, exposure: [] },
        { seatId: '2D', sunMinutes: 26, weightedMinutes: 20, exposure: [] },
      ],
    }

    // Left avg (2A=20) vs right avg (1B=18, 2C=20 => 19): diff 1 < 5
    // Front avg (1B=18) vs back avg (20,8,20 => 16): diff 2 < 5
    const advice = seatAdvice(result, car)
    expect(advice.side).toBeNull()
    expect(advice.headline).toBe('Best: back row, middle.')
    expect(advice.detail).toBe('About 10 of 100 min in the sun.')
  })

  it('gives specific sunny-seat warning when a chosen seat is not among the good seats', () => {
    const result = makeBusResult(100, (seatId, x) => {
      if (seatId === '2A') return { sun: 41, weighted: 35 }
      if (x < -0.2) return { sun: 38, weighted: 30 }
      if (x > 0.2) return { sun: 5, weighted: 3 }
      return { sun: 20, weighted: 15 }
    })

    const advice = seatAdvice(result, VEHICLES.bus, '2A')
    expect(advice.headline).toBe('Row 2, left window: 41 min in the sun.')
    expect(advice.detail).toBe('Sit on the right instead: about 5 min.')
    expect(advice.tone).toBe('sun')
    expect(advice.kind).toBe('chosen-bad')
  })

  it('names a seat when the chosen one is already on the better side', () => {
    const result = makeBusResult(100, (seatId, x) => {
      if (seatId === '11C') return { sun: 5, weighted: 3 }
      return x < -0.2 ? { sun: 30, weighted: 20 } : { sun: 60, weighted: 50 }
    })
    const advice = seatAdvice(result, VEHICLES.bus, '5B')
    expect(advice.side).toBe('left')
    expect(advice.detail).toBe('Try back bench, left of centre instead: about 5 min.')
  })

  it('confirms when a chosen seat is among the good seats', () => {
    const result = makeBusResult(118, (_seatId, x) => {
      if (x < -0.2) return { sun: 45, weighted: 38 }
      if (x > 0.2) return { sun: 5, weighted: 3 }
      return { sun: 20, weighted: 15 }
    })

    const advice = seatAdvice(result, VEHICLES.bus, '5E')
    expect(advice.headline).toBe('Good pick.')
    expect(advice.detail).toBe(
      'Row 5, right window: about 5 of 118 min in the sun.',
    )
    expect(advice.tone).toBe('shade')
    expect(advice.kind).toBe('chosen-good')
  })

  it('confirms a zero-sun good chosen seat without printing (0 min)', () => {
    const result = makeBusResult(60, (_seatId, x) => {
      if (x < -0.2) return { sun: 35, weighted: 28 }
      if (x > 0.2) return { sun: 0, weighted: 0 }
      return { sun: 12, weighted: 9 }
    })

    const advice = seatAdvice(result, VEHICLES.bus, '6E')
    expect(advice.headline).toBe('Good pick.')
    expect(advice.detail).toBe('Row 6, right window: no sun on this trip.')
    expect(advice.detail).not.toContain('(0 min)')
    expect(advice.tone).toBe('shade')
  })

  it('keeps the "any seat" wording when seatMatters is false', () => {
    const result = makeBusResult(
      42,
      () => ({ sun: 12, weighted: 10 }),
      false,
    )

    const advice = seatAdvice(result, VEHICLES.bus, '3A')
    expect(advice.headline).toBe('Any seat works.')
    expect(advice.detail).toBe('The sun hits every seat about the same.')
    expect(advice.tone).toBe('shade')
    expect(advice.goodSeatIds).toEqual([])
    expect(advice.kind).toBe('any')
  })

  it('keeps the night wording when no seat gets sun', () => {
    const result = makeBusResult(
      42,
      () => ({ sun: 0, weighted: 0 }),
      false,
    )

    const advice = seatAdvice(result, VEHICLES.bus, '3A')
    expect(advice.headline).toBe('No sun on this trip.')
    expect(advice.detail).toBe('Sit anywhere.')
    expect(advice.tone).toBe('shade')
    expect(advice.goodSeatIds).toEqual([])
    expect(advice.kind).toBe('night')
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
