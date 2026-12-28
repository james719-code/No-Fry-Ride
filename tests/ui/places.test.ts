import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Place } from '../../src/core/api'
import { loadPlaces, searchPlaces } from '../../src/services/places'

const SAMPLE_PLACES: (Place & { rank?: number })[] = [
  {
    name: 'Naga City',
    kind: 'City',
    area: 'Camarines Sur',
    coord: [123.18139, 13.61917],
    rank: 2,
  },
  {
    name: 'SM City Naga',
    kind: 'Mall',
    area: 'Naga City, Camarines Sur',
    coord: [123.185, 13.621],
    rank: 1,
  },
  {
    name: 'Peñafrancia Basilica',
    kind: 'Attraction',
    area: 'Naga City, Camarines Sur',
    coord: [123.195, 13.63],
    rank: 5,
  },
  {
    name: 'Legazpi City',
    kind: 'City',
    area: 'Albay',
    coord: [123.74073, 13.14125],
    rank: 1,
  },
  {
    name: 'San José',
    kind: 'Municipality',
    area: 'Camarines Sur',
    coord: [123.516, 13.702],
    rank: 8,
  },
  {
    name: 'Bicol Central Station',
    kind: 'Bus Station',
    area: 'Naga City, Camarines Sur',
    coord: [123.187, 13.622],
    rank: 3,
  },
  {
    name: 'Naga Airport',
    kind: 'Airport',
    area: 'Pili, Camarines Sur',
    coord: [123.27, 13.584],
    rank: 4,
  },
]

describe('searchPlaces', () => {
  it('matches case-insensitively and accent-insensitively', () => {
    expect(searchPlaces(SAMPLE_PLACES, 'PENAFRANCIA').map((p) => p.name)).toEqual([
      'Peñafrancia Basilica',
    ])
    expect(searchPlaces(SAMPLE_PLACES, 'peña').map((p) => p.name)).toEqual([
      'Peñafrancia Basilica',
    ])
    expect(searchPlaces(SAMPLE_PLACES, 'san jose').map((p) => p.name)).toEqual([
      'San José',
    ])
    expect(searchPlaces(SAMPLE_PLACES, 'SAN JOSÉ').map((p) => p.name)).toEqual([
      'San José',
    ])
  })

  it('requires every query word to match the start of a word in name or area', () => {
    // Substring in the middle of a word must NOT match
    expect(searchPlaces(SAMPLE_PLACES, 'aga')).toEqual([])
    expect(searchPlaces(SAMPLE_PLACES, 'gazpi')).toEqual([])

    // Word starts across name and area must match
    expect(searchPlaces(SAMPLE_PLACES, 'bicol cam').map((p) => p.name)).toEqual([
      'Bicol Central Station',
    ])
    expect(searchPlaces(SAMPLE_PLACES, 'pili air').map((p) => p.name)).toEqual([
      'Naga Airport',
    ])

    // Every word must match
    expect(searchPlaces(SAMPLE_PLACES, 'naga albay')).toEqual([])
  })

  it('orders name-prefix matches first, then by rank ascending', () => {
    const names = searchPlaces(SAMPLE_PLACES, 'naga').map((p) => p.name)
    // Name-prefix matches ("Naga City" rank 2, "Naga Airport" rank 4)
    // must come before non-prefix matches ("SM City Naga" rank 1,
    // "Bicol Central Station" rank 3, "Peñafrancia Basilica" rank 5)
    expect(names).toEqual([
      'Naga City',
      'Naga Airport',
      'SM City Naga',
      'Bicol Central Station',
      'Peñafrancia Basilica',
    ])
  })

  it('respects the limit argument', () => {
    expect(searchPlaces(SAMPLE_PLACES, 'cam', 2)).toHaveLength(2)
    expect(searchPlaces(SAMPLE_PLACES, 'cam', 0)).toEqual([])
  })

  it('returns top-ranked places for an empty query', () => {
    const top = searchPlaces(SAMPLE_PLACES, '', 3).map((p) => p.name)
    expect(top).toEqual(['SM City Naga', 'Legazpi City', 'Naga City'])
  })
})

describe('loadPlaces', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('loads tuples from /map/places.json, sorts by rank, and retains rank in searchPlaces', async () => {
    const raw = [
      ['Naga Airport', 'Airport', 'Pili, Camarines Sur', 123.27, 13.584, 20],
      ['SM City Naga', 'Mall', 'Naga City, Camarines Sur', 123.185, 13.621, 5],
      ['Naga City', 'City', 'Camarines Sur', 123.18139, 13.61917, 10],
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => raw,
      }),
    )

    const loaded = await loadPlaces()
    expect(loaded).toEqual([
      {
        name: 'SM City Naga',
        kind: 'Mall',
        area: 'Naga City, Camarines Sur',
        coord: [123.185, 13.621],
      },
      {
        name: 'Naga City',
        kind: 'City',
        area: 'Camarines Sur',
        coord: [123.18139, 13.61917],
      },
      {
        name: 'Naga Airport',
        kind: 'Airport',
        area: 'Pili, Camarines Sur',
        coord: [123.27, 13.584],
      },
    ])

    // Even if caller shuffles the array, searchPlaces still knows each place's rank
    const shuffled = [loaded[2], loaded[1], loaded[0]]
    expect(searchPlaces(shuffled, 'naga').map((p) => p.name)).toEqual([
      'Naga City',
      'Naga Airport',
      'SM City Naga',
    ])
  })

  it('throws when the fetch response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }),
    )

    await expect(loadPlaces()).rejects.toThrow('404')
  })
})
