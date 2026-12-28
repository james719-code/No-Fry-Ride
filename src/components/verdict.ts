import type { TripErrorCode } from '@/core/api'
import type { TripResult, Vehicle } from '@/core/types'

export type VerdictKind = 'night' | 'any' | 'best' | 'compare' | 'summary'

export interface Verdict {
  kind: VerdictKind
  primary: string
  secondary: string | null
}

const ERROR_MESSAGES: Record<TripErrorCode, string> = {
  'no-route': 'No road route between these places.',
  'outside-bicol': 'Pick places inside the Bicol Region.',
  'same-place': 'Pick two different places.',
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

export function formatVerdict(
  result: TripResult,
  vehicle: Vehicle,
  chosenSeatId: string | null,
): Verdict {
  const seatById = new Map(vehicle.seats.map((seat) => [seat.id, seat]))
  const resultById = new Map(result.seats.map((seat) => [seat.seatId, seat]))

  const passengerResults = result.seats.filter(
    (entry) => !seatById.get(entry.seatId)?.isDriver,
  )

  const maxSunMinutes = passengerResults.reduce(
    (max, entry) => Math.max(max, entry.sunMinutes),
    0,
  )

  if (maxSunMinutes <= 0) {
    return {
      kind: 'night',
      primary: 'No sun on this trip. Sit anywhere.',
      secondary: null,
    }
  }

  if (!result.seatMatters) {
    return {
      kind: 'any',
      primary: 'Any seat works. The sun hits every seat about the same.',
      secondary: null,
    }
  }

  const roadMin = Math.round(result.roadMinutes)
  const bestSeat = seatById.get(result.bestSeatId)
  const bestResult = resultById.get(result.bestSeatId)
  const bestMin = bestResult ? Math.round(bestResult.sunMinutes) : 0
  const bestLine = bestSeat
    ? `Best seat: ${lowercaseFirst(bestSeat.label)} (${bestMin} min).`
    : null

  const chosenSeat =
    chosenSeatId !== null ? seatById.get(chosenSeatId) : undefined
  const chosenResult =
    chosenSeatId !== null ? resultById.get(chosenSeatId) : undefined

  if (chosenSeat && !chosenSeat.isDriver && chosenResult) {
    const chosenMin = Math.round(chosenResult.sunMinutes)
    const chosenLine = `${capitalizeFirst(chosenSeat.label)}: in the sun for ${chosenMin} of ${roadMin} min.`

    if (chosenSeat.id === result.bestSeatId) {
      return {
        kind: 'best',
        primary: chosenLine,
        secondary: 'Good pick. This is the shadiest seat.',
      }
    }

    return {
      kind: 'compare',
      primary: chosenLine,
      secondary: bestLine,
    }
  }

  return {
    kind: 'summary',
    primary: bestLine ?? 'Select a seat to see sun exposure.',
    secondary: null,
  }
}
