import { asset } from '@/lib/asset'
import type { Place } from '@/core/api'

type RawPlaceRow = [
  name: string,
  kind: string,
  area: string,
  lng: number,
  lat: number,
  rank: number,
]

const placeRanks = new WeakMap<Place, number>()
const placeWords = new WeakMap<Place, { name: string[]; area: string[] }>()

function wordsOf(place: Place) {
  let words = placeWords.get(place)
  if (!words) {
    words = { name: tokenize(place.name), area: tokenize(place.area) }
    placeWords.set(place, words)
  }
  return words
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function tokenize(value: string): string[] {
  const normalized = normalizeText(value).trim()
  if (!normalized) return []
  return normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

function getPlaceRank(place: Place, fallbackIndex: number): number {
  const stored = placeRanks.get(place)
  if (stored !== undefined) return stored
  const maybeRank = (place as Place & { rank?: unknown }).rank
  if (typeof maybeRank === 'number' && Number.isFinite(maybeRank)) {
    return maybeRank
  }
  return fallbackIndex
}

/**
 * Fetches `/map/places.json` (`[name, kind, area, lng, lat, rank][]`)
 * and returns places sorted by importance (lowest rank first).
 */
export async function loadPlaces(url = asset('/map/places.json')): Promise<Place[]> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Failed to load places (${response.status})`)
  }
  const rows = (await response.json()) as RawPlaceRow[]
  if (!Array.isArray(rows)) {
    throw new Error('Invalid places data')
  }

  const entries: { place: Place; rank: number; index: number }[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!Array.isArray(row) || row.length < 6) continue
    const [name, kind, area, lng, lat, rank] = row
    if (
      typeof name !== 'string' ||
      typeof kind !== 'string' ||
      typeof area !== 'string' ||
      typeof lng !== 'number' ||
      typeof lat !== 'number' ||
      typeof rank !== 'number'
    ) {
      continue
    }
    const place: Place = {
      name,
      kind,
      area,
      coord: [lng, lat],
    }
    placeRanks.set(place, rank)
    entries.push({ place, rank, index: i })
  }

  entries.sort((a, b) => a.rank - b.rank || a.index - b.index)
  return entries.map((entry) => entry.place)
}

/**
 * Accent- and case-insensitive search over places.
 * Every query word must match the start of a word in `name` or `area`.
 * Results are ordered with name-prefix matches first, then by rank ascending.
 */
export function searchPlaces(places: Place[], query: string, limit = 8): Place[] {
  if (limit <= 0) return []

  const queryWords = tokenize(query)
  const queryPrefix = queryWords.join(' ')

  const matches: {
    place: Place
    isNamePrefix: boolean
    rank: number
    index: number
  }[] = []

  for (let i = 0; i < places.length; i++) {
    const place = places[i]
    const { name: nameWords, area: areaWords } = wordsOf(place)

    if (queryWords.length > 0) {
      const allWords = nameWords.concat(areaWords)
      const matched = queryWords.every((qw) =>
        allWords.some((word) => word.startsWith(qw)),
      )
      if (!matched) continue
    }

    const isNamePrefix =
      queryWords.length > 0 && nameWords.join(' ').startsWith(queryPrefix)

    matches.push({
      place,
      isNamePrefix,
      rank: getPlaceRank(place, i),
      index: i,
    })
  }

  matches.sort((a, b) => {
    if (a.isNamePrefix !== b.isNamePrefix) {
      return a.isNamePrefix ? -1 : 1
    }
    if (a.rank !== b.rank) {
      return a.rank - b.rank
    }
    return a.index - b.index
  })

  return matches.slice(0, limit).map((m) => m.place)
}
