import type { TripErrorCode } from '@/core/api'
import type { Seat, SeatResult, TripResult, Vehicle, VehicleId } from '@/core/types'

export type AdviceTone = 'shade' | 'sun'
export type AdviceSide = 'left' | 'right' | 'front' | 'back' | null
export type AdviceKind = 'night' | 'any' | 'advice' | 'chosen-good' | 'chosen-bad'

export interface SeatAdvice {
  headline: string
  detail: string | null
  tone: AdviceTone
  side: AdviceSide
  goodSeatIds: string[]
  kind: AdviceKind
}

interface SeatEntry {
  seat: Seat
  result: SeatResult
}

const ERROR_MESSAGES: Record<TripErrorCode, string> = {
  'no-route': 'No road route between these places.',
  'outside-bicol': 'Pick places inside the Bicol Region.',
  'same-place': 'Pick two different places.',
  'too-far-to-walk': 'That is too far to walk. Pick places within 10 km, or choose a vehicle.',
  'data-missing': 'The road map did not load. Reload the page to try again.',
}

export function formatTripError(code: TripErrorCode): string {
  return ERROR_MESSAGES[code]
}

function capitalizeFirst(text: string): string {
  if (!text) return text
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function lowercaseFirst(text: string): string {
  if (!text) return text
  return text.charAt(0).toLowerCase() + text.slice(1)
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

/** Average for the seats furthest from the middle, which are the ones by the window. */
function outerAverage(entries: SeatEntry[]): number {
  const edge = Math.max(...entries.map((entry) => Math.abs(entry.seat.x)))
  return average(
    entries
      .filter((entry) => Math.abs(entry.seat.x) >= edge - 0.05)
      .map((entry) => entry.result.weightedMinutes),
  )
}

function extractRowNumber(seat: Seat, vehicleId: VehicleId): number | null {
  const rowLabel = /\brow\s+(\d+)\b/i.exec(seat.label)
  if (rowLabel) return Number(rowLabel[1])

  if (vehicleId === 'jeepney') {
    const benchLabel = /\bseat\s+(\d+)\b/i.exec(seat.label)
    if (benchLabel) return Number(benchLabel[1])
  }

  const idMatch = /^(\d+)[a-z]/i.exec(seat.id)
  if (idMatch) return Number(idMatch[1])

  return null
}

function isOnAdvisedSide(
  seat: Seat,
  side: AdviceSide,
  frontCutY: number,
  backCutY: number,
): boolean {
  switch (side) {
    case 'left':
      return seat.x < -0.2
    case 'right':
      return seat.x > 0.2
    case 'front':
      return seat.y >= frontCutY - 1e-9
    case 'back':
      return seat.y <= backCutY + 1e-9
    default:
      return true
  }
}

function isWindowSeat(seat: Seat, maxAbsX: number): boolean {
  if (/\bwindow\b/i.test(seat.label)) return true
  return maxAbsX > 0.2 && Math.abs(seat.x) >= maxAbsX - 0.05
}

/** Names the sunny seats inside an otherwise good run of rows, so the advice never covers them. */
function seatsToAvoid(entries: SeatEntry[], goodSeatIdSet: Set<string>): string {
  const bad = entries.filter((entry) => !goodSeatIdSet.has(entry.seat.id))
  if (bad.length === 0) return ''
  const maxAbsX = Math.max(...entries.map((entry) => Math.abs(entry.seat.x)))
  if (bad.every((entry) => entry.seat.x <= -maxAbsX + 0.05)) return ', but not by the left window'
  if (bad.every((entry) => entry.seat.x >= maxAbsX - 0.05)) return ', but not by the right window'
  return ', in a ticked seat'
}

/**
 * Checks whether the good seats on the advised side of a bus, van, or jeepney
 * form a contiguous run of rows reaching the back row.
 */
function findRunToBackStartRow(
  passengerEntries: SeatEntry[],
  goodSeatIdSet: Set<string>,
  vehicle: Vehicle,
  side: AdviceSide,
): { row: number; avoid: string } | null {
  if (
    vehicle.id !== 'bus' &&
    vehicle.id !== 'van' &&
    vehicle.id !== 'jeepney'
  ) {
    return null
  }
  if (side === 'front' || side === null) return null

  const sideEntries = passengerEntries.filter((entry) => {
    if (side === 'left') return entry.seat.x < -0.2
    if (side === 'right') return entry.seat.x > 0.2
    return true
  })

  if (sideEntries.length === 0) return null

  // Group seats by y coordinate (tolerance 0.05m) from front (+y) to back (-y).
  const rowGroups: { y: number; entries: SeatEntry[] }[] = []
  const sorted = [...sideEntries].sort((a, b) => b.seat.y - a.seat.y)
  for (const entry of sorted) {
    const existing = rowGroups.find((g) => Math.abs(g.y - entry.seat.y) < 0.05)
    if (existing) {
      existing.entries.push(entry)
    } else {
      rowGroups.push({ y: entry.seat.y, entries: [entry] })
    }
  }

  if (rowGroups.length < 2) return null

  const rowHasGood = rowGroups.map((group) =>
    group.entries.some((e) => goodSeatIdSet.has(e.seat.id)),
  )

  // Must reach the back-most row.
  if (!rowHasGood[rowHasGood.length - 1]) return null

  // Walk backwards from the back row while rows remain good.
  let startIndex = rowHasGood.length - 1
  while (startIndex > 0 && rowHasGood[startIndex - 1]) {
    startIndex -= 1
  }

  // Must be a run of at least 2 rows, with no disjoint good rows in front of it.
  if (rowHasGood.length - startIndex < 2) return null
  for (let i = 0; i < startIndex; i++) {
    if (rowHasGood[i]) return null
  }

  // Find a row number for the starting row.
  const startGroup = rowGroups[startIndex]
  for (const entry of startGroup.entries) {
    const rowNum = extractRowNumber(entry.seat, vehicle.id)
    if (rowNum !== null) {
      const inRun = rowGroups.slice(startIndex).flatMap((group) => group.entries)
      return { row: rowNum, avoid: seatsToAvoid(inRun, goodSeatIdSet) }
    }
  }

  return null
}

/**
 * Produces practical, human-readable seating advice for a trip result and vehicle,
 * optionally tailored to a passenger's chosen seat.
 */
export function seatAdvice(
  result: TripResult,
  vehicle: Vehicle,
  chosenSeatId?: string | null,
): SeatAdvice {
  const resultById = new Map(result.seats.map((entry) => [entry.seatId, entry]))
  const passengerEntries: SeatEntry[] = []

  for (const seat of vehicle.seats) {
    if (seat.isDriver) continue
    const seatResult = resultById.get(seat.id)
    if (seatResult) {
      passengerEntries.push({ seat, result: seatResult })
    }
  }

  const maxSun = passengerEntries.reduce(
    (max, entry) => Math.max(max, entry.result.sunMinutes),
    0,
  )

  if (passengerEntries.length === 0 || result.roadMinutes <= 0 || maxSun <= 0) {
    return {
      headline: 'No sun on this trip.',
      detail: 'Sit anywhere.',
      tone: 'shade',
      side: null,
      goodSeatIds: [],
      kind: 'night',
    }
  }

  if (!result.seatMatters) {
    return {
      headline: 'Any seat works.',
      detail: 'The sun hits every seat about the same.',
      tone: 'shade',
      side: null,
      goodSeatIds: [],
      kind: 'any',
    }
  }

  const roadMin = Math.round(result.roadMinutes)
  const diffThreshold = 0.05 * result.roadMinutes
  const minWeighted = Math.min(
    ...passengerEntries.map((entry) => entry.result.weightedMinutes),
  )
  const goodThreshold = minWeighted + 0.02 * result.roadMinutes + 1e-9

  const goodEntries = passengerEntries.filter(
    (entry) => entry.result.weightedMinutes <= goodThreshold,
  )
  const goodSeatIds = goodEntries.map((entry) => entry.seat.id)
  const goodSeatIdSet = new Set(goodSeatIds)

  const bestEntry =
    passengerEntries.find((e) => e.seat.id === result.bestSeatId) ??
    goodEntries[0] ??
    passengerEntries[0]

  // 1. Compare left (x < -0.2) vs right (x > 0.2)
  const leftEntries = passengerEntries.filter((e) => e.seat.x < -0.2)
  const rightEntries = passengerEntries.filter((e) => e.seat.x > 0.2)

  // Precompute front/back thirds by y
  const ys = passengerEntries.map((e) => e.seat.y)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const spanY = maxY - minY
  const frontCutY = maxY - spanY / 3
  const backCutY = minY + spanY / 3

  let side: AdviceSide = null
  let generalHeadline = `Best: ${lowercaseFirst(bestEntry.seat.label)}.`

  if (leftEntries.length > 0 && rightEntries.length > 0) {
    const leftAvg = average(leftEntries.map((e) => e.result.weightedMinutes))
    const rightAvg = average(rightEntries.map((e) => e.result.weightedMinutes))
    // With a low sun a side can win on average while its window seats are the sunniest on board.
    const leftWindow = outerAverage(leftEntries)
    const rightWindow = outerAverage(rightEntries)
    const windowsAgree =
      rightAvg < leftAvg ? rightWindow <= leftWindow + 1e-9 : leftWindow <= rightWindow + 1e-9
    if (windowsAgree && Math.abs(leftAvg - rightAvg) >= diffThreshold - 1e-9) {
      if (rightAvg < leftAvg) {
        side = 'right'
        generalHeadline = 'Sit on the right.'
      } else {
        side = 'left'
        generalHeadline = 'Sit on the left.'
      }
    }
  }

  // 2. Otherwise compare front third vs back third by y
  if (side === null && spanY > 1e-6) {
    const frontEntries = passengerEntries.filter(
      (e) => e.seat.y >= frontCutY - 1e-9,
    )
    const backEntries = passengerEntries.filter(
      (e) => e.seat.y <= backCutY + 1e-9,
    )
    if (frontEntries.length > 0 && backEntries.length > 0) {
      const frontAvg = average(frontEntries.map((e) => e.result.weightedMinutes))
      const backAvg = average(backEntries.map((e) => e.result.weightedMinutes))
      if (Math.abs(frontAvg - backAvg) >= diffThreshold - 1e-9) {
        if (backAvg < frontAvg) {
          side = 'back'
          generalHeadline = 'Sit near the back.'
        } else {
          side = 'front'
          generalHeadline = 'Sit near the front.'
        }
      }
    }
  }

  // Never send people to one side while most good seats are on the other: name the seat instead.
  const goodOn = (where: AdviceSide) =>
    goodEntries.filter((entry) => isOnAdvisedSide(entry.seat, where, frontCutY, backCutY)).length
  const opposite = { left: 'right', right: 'left', front: 'back', back: 'front' } as const
  if (side !== null && (goodOn(side) === 0 || goodOn(side) < goodOn(opposite[side]))) {
    side = null
    generalHeadline = `Best: ${lowercaseFirst(bestEntry.seat.label)}.`
  }

  const advisedGoodEntries = goodEntries.filter((entry) =>
    isOnAdvisedSide(entry.seat, side, frontCutY, backCutY),
  )
  const repGoodEntries =
    advisedGoodEntries.length > 0 ? advisedGoodEntries : goodEntries
  const advisedSunMin = Math.round(
    average(repGoodEntries.map((entry) => entry.result.sunMinutes)),
  )

  // 3. Chosen seat mode
  if (chosenSeatId) {
    const chosen = passengerEntries.find((e) => e.seat.id === chosenSeatId)
    if (chosen) {
      const chosenSunMin = Math.round(chosen.result.sunMinutes)
      const chosenLabel = capitalizeFirst(chosen.seat.label)

      if (goodSeatIdSet.has(chosen.seat.id)) {
        const detail =
          chosenSunMin <= 0
            ? `${chosenLabel}: no sun on this trip.`
            : `${chosenLabel}: about ${chosenSunMin} of ${roadMin} min in the sun.`
        return {
          headline: 'Good pick.',
          detail,
          tone: 'shade',
          side,
          goodSeatIds,
          kind: 'chosen-good',
        }
      }

      const headline =
        chosenSunMin <= 0
          ? `${chosenLabel}: minimal sun.`
          : `${chosenLabel}: ${chosenSunMin} min in the sun.`

      // Already on the better side: name the seat, since "sit on the left instead" would not help.
      const alreadyThere =
        side !== null && isOnAdvisedSide(chosen.seat, side, frontCutY, backCutY)
      const insteadPrefix = alreadyThere
        ? `Try ${lowercaseFirst(bestEntry.seat.label)} instead`
        : side === 'right'
          ? 'Sit on the right instead'
          : side === 'left'
            ? 'Sit on the left instead'
            : side === 'back'
              ? 'Sit near the back instead'
              : side === 'front'
                ? 'Sit near the front instead'
                : `Try ${lowercaseFirst(bestEntry.seat.label)} instead`

      const insteadSunMin = alreadyThere
        ? Math.round(bestEntry.result.sunMinutes)
        : advisedSunMin
      const detail =
        insteadSunMin <= 0
          ? `${insteadPrefix}: no sun on this trip.`
          : `${insteadPrefix}: about ${insteadSunMin} min.`

      return {
        headline,
        detail,
        tone: 'sun',
        side,
        goodSeatIds,
        kind: 'chosen-bad',
      }
    }
  }

  // When even the best seats are sunny for most of the trip, say so instead of promising shade.
  const leastWeighted = average(repGoodEntries.map((entry) => entry.result.weightedMinutes))
  if (advisedSunMin >= 0.6 * result.roadMinutes && leastWeighted >= 0.3 * result.roadMinutes) {
    const where =
      side === 'left' || side === 'right'
        ? `The ${side} side gets a little less.`
        : side === 'front' || side === 'back'
          ? `The ${side} gets a little less.`
          : `${capitalizeFirst(bestEntry.seat.label)} gets a little less.`
    return {
      headline: 'Sunny in every seat.',
      detail: `${where} Even the best seat gets about ${Math.round(bestEntry.result.sunMinutes)} of ${roadMin} min.`,
      tone: 'sun',
      side,
      goodSeatIds,
      kind: 'advice',
    }
  }

  // 4. General advice detail
  const run = findRunToBackStartRow(
    passengerEntries,
    goodSeatIdSet,
    vehicle,
    side,
  )

  const sunPhrase =
    advisedSunMin <= 0
      ? 'No sun on this trip.'
      : `About ${advisedSunMin} of ${roadMin} min in the sun.`

  let locationPhrase: string | null = null

  if (run !== null) {
    locationPhrase = `Best from row ${run.row} back${run.avoid}.`
  } else {
    const maxAbsX = Math.max(
      ...passengerEntries.map((entry) => Math.abs(entry.seat.x)),
    )
    const rankedGood = [...repGoodEntries].sort((a, b) => {
      const aWin = isWindowSeat(a.seat, maxAbsX) ? 0 : 1
      const bWin = isWindowSeat(b.seat, maxAbsX) ? 0 : 1
      if (aWin !== bWin) return aWin - bWin

      if (a.result.weightedMinutes !== b.result.weightedMinutes) {
        return a.result.weightedMinutes - b.result.weightedMinutes
      }
      return a.result.sunMinutes - b.result.sunMinutes
    })

    const picks = rankedGood.slice(0, 2)
    if (side === null) {
      // Headline is already the best seat's label; mention a second good seat if any.
      const alt = picks.find((p) => p.seat.id !== bestEntry.seat.id)
      if (alt) {
        locationPhrase = `Also good: ${lowercaseFirst(alt.seat.label)}.`
      }
    } else if (picks.length === 2) {
      locationPhrase = `${capitalizeFirst(picks[0].seat.label)} or ${lowercaseFirst(picks[1].seat.label)}.`
    } else if (picks.length === 1) {
      locationPhrase = `${capitalizeFirst(picks[0].seat.label)}.`
    }
  }

  const detail = locationPhrase ? `${locationPhrase} ${sunPhrase}` : sunPhrase

  return {
    headline: generalHeadline,
    detail,
    tone: 'shade',
    side,
    goodSeatIds,
    kind: 'advice',
  }
}
