import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createRegionIndex } from '../../data/lib/geo.mjs'
import { buildBaseTowns, buildPlacesList, classifyOsmPlace } from '../../data/lib/places.mjs'

const provinces = JSON.parse(fs.readFileSync('data/source/provinces.geojson', 'utf8'))
const sourcePlaces = JSON.parse(fs.readFileSync('data/source/places.json', 'utf8'))
const sourceMunicipalities = JSON.parse(fs.readFileSync('data/source/municipalities.json', 'utf8'))
const regionIndex = createRegionIndex(provinces)

describe('places pipeline', () => {
  it('loads all 114 Bicol cities and towns ranked by population', () => {
    const towns = buildBaseTowns(sourcePlaces, sourceMunicipalities)
    expect(towns).toHaveLength(114)
    expect(towns.filter((t) => t.kind === 'city')).toHaveLength(7)
    expect(towns.filter((t) => t.kind === 'town')).toHaveLength(107)

    // Sorted by population descending -> rank 1 is Legazpi City, rank 2 is Naga City
    expect(towns[0].name).toBe('Legazpi City')
    expect(towns[0].rank).toBe(1)
    expect(towns[1].name).toBe('Naga City')
    expect(towns[1].rank).toBe(2)
    expect(towns[113].rank).toBe(114)
  })

  it('classifies OSM POIs, assigns Town + Province area, and deduplicates within 300 m', () => {
    expect(classifyOsmPlace({ name: 'Bicol International Airport', aeroway: 'aerodrome' })?.kind).toBe('airport')
    expect(classifyOsmPlace({ name: 'Matnog Port', amenity: 'ferry_terminal' })?.kind).toBe('ferry terminal')
    expect(classifyOsmPlace({ name: 'SM City Naga', shop: 'mall' })?.kind).toBe('mall')
    expect(classifyOsmPlace({ name: 'Unnamed' })).toBeNull()

    const osmElements = [
      // Duplicate of Naga City within 300 m -> must be dropped in favour of base city
      { type: 'node', id: 1, lon: 123.1815, lat: 13.6192, tags: { name: 'Naga City', place: 'suburb' } },
      // Valid mall near Naga City
      {
        type: 'way',
        id: 2,
        center: { lon: 123.185, lat: 13.622 },
        tags: { name: 'SM City Naga', shop: 'mall' },
      },
      // Same-name mall 50 m away -> dropped as duplicate within 300 m
      {
        type: 'node',
        id: 3,
        lon: 123.1853,
        lat: 13.6221,
        tags: { name: 'SM City Naga', shop: 'mall' },
      },
      // Beach in Caramoan, Camarines Sur
      {
        type: 'node',
        id: 4,
        lon: 123.865,
        lat: 13.772,
        tags: { name: 'Gota Beach', natural: 'beach' },
      },
      // Outside Bicol (Manila) -> must be dropped
      {
        type: 'node',
        id: 5,
        lon: 120.9842,
        lat: 14.5995,
        tags: { name: 'Rizal Park', tourism: 'attraction' },
      },
    ]

    const list = buildPlacesList({
      sourcePlaces,
      sourceMunicipalities,
      osmElements,
      regionIndex,
    })

    // 114 base towns + SM City Naga + Gota Beach = 116
    expect(list).toHaveLength(116)

    const sm = list.find((p) => p[0] === 'SM City Naga')
    expect(sm).toBeDefined()
    expect(sm![1]).toBe('mall')
    expect(sm![2]).toBe('Naga City, Camarines Sur')
    expect(sm![5]).toBeGreaterThan(114)

    const beach = list.find((p) => p[0] === 'Gota Beach')
    expect(beach).toBeDefined()
    expect(beach![1]).toBe('beach')
    expect(beach![2]).toBe('Caramoan, Camarines Sur')

    // Two different "Bato" towns (> 100 km apart: Cam Sur & Catanduanes) are BOTH preserved
    expect(list.filter((p) => p[0] === 'Bato')).toHaveLength(2)

    // Manila entry dropped
    expect(list.find((p) => p[0] === 'Rizal Park')).toBeUndefined()
  })
})
