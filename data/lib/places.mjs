import { distanceMeters } from './geo.mjs'

export const PROVINCE_BY_CODE = {
  '0500500000': 'Albay',
  '0501600000': 'Camarines Norte',
  '0501700000': 'Camarines Sur',
  '0502000000': 'Catanduanes',
  '0504100000': 'Masbate',
  '0506200000': 'Sorsogon',
}

const MAX_JSON_BYTES = 4 * 1024 * 1024
const DEDUP_METERS = 300

function normName(name) {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function roundCoord(v) {
  return Math.round(v * 1e5) / 1e5
}

/**
 * Classify an OSM element's tags into `{ kind, rank }`, or `null` if not kept.
 * Lower rank = more important.
 *
 * @param {Record<string, string> | undefined} tags
 * @returns {{ kind: string, rank: number } | null}
 */
export function classifyOsmPlace(tags) {
  if (!tags || typeof tags.name !== 'string' || !tags.name.trim()) return null

  const aeroway = tags.aeroway?.trim().toLowerCase()
  if (aeroway === 'aerodrome' || aeroway === 'terminal') {
    return { kind: 'airport', rank: 200 }
  }

  const amenity = tags.amenity?.trim().toLowerCase()
  if (amenity === 'ferry_terminal') return { kind: 'ferry terminal', rank: 210 }
  if (amenity === 'bus_station') return { kind: 'bus station', rank: 220 }

  const shop = tags.shop?.trim().toLowerCase()
  if (shop === 'mall') return { kind: 'mall', rank: 240 }

  if (amenity === 'hospital') return { kind: 'hospital', rank: 250 }
  if (amenity === 'university') return { kind: 'university', rank: 260 }
  if (amenity === 'townhall') return { kind: 'town hall', rank: 280 }

  const place = tags.place?.trim().toLowerCase()
  if (place === 'suburb') return { kind: 'suburb', rank: 290 }
  if (place === 'quarter') return { kind: 'quarter', rank: 300 }

  const tourism = tags.tourism?.trim().toLowerCase()
  if (tourism === 'attraction' || tourism === 'viewpoint' || tourism === 'museum') {
    return { kind: 'attraction', rank: 310 }
  }

  const natural = tags.natural?.trim().toLowerCase()
  if (natural === 'beach') return { kind: 'beach', rank: 320 }

  if (place === 'village') return { kind: 'village', rank: 330 }
  if (amenity === 'marketplace') return { kind: 'market', rank: 340 }
  if (amenity === 'college') return { kind: 'college', rank: 350 }
  if (tourism === 'hotel' || tourism === 'resort') return { kind: 'hotel', rank: 360 }

  if (place === 'neighbourhood') return { kind: 'neighbourhood', rank: 380 }
  if (place === 'hamlet') return { kind: 'hamlet', rank: 400 }
  if (amenity === 'school') return { kind: 'school', rank: 450 }

  return null
}

/**
 * Extract the 114 Bicol cities and towns from `data/source/places.json` and `municipalities.json`.
 * Returns entries sorted by descending population with rank 1..114.
 *
 * @param {any[]} sourcePlaces
 * @param {any[]} sourceMunicipalities
 */
export function buildBaseTowns(sourcePlaces, sourceMunicipalities) {
  const byId = new Map()

  for (const m of sourceMunicipalities) {
    const province = PROVINCE_BY_CODE[m.provinceCode]
    if (!province || !Array.isArray(m.coordinates)) continue
    byId.set(m.id, {
      id: m.id,
      name: m.name.trim(),
      kind: 'town',
      province,
      lng: m.coordinates[0],
      lat: m.coordinates[1],
      population: Number(m.population) || 0,
    })
  }

  for (const p of sourcePlaces) {
    if (p.kind !== 'City' && p.kind !== 'Municipality') continue
    const province = PROVINCE_BY_CODE[p.provinceCode]
    if (!province || !Array.isArray(p.coordinates)) continue
    byId.set(p.id, {
      id: p.id,
      name: p.name.trim(),
      kind: p.kind === 'City' ? 'city' : 'town',
      province,
      lng: p.coordinates[0],
      lat: p.coordinates[1],
      population: Number(p.population) || 0,
    })
  }

  const towns = [...byId.values()]
  towns.sort((a, b) => b.population - a.population || a.name.localeCompare(b.name))
  return towns.map((t, idx) => ({
    ...t,
    rank: idx + 1,
  }))
}

/**
 * Build the compact places array `[name, kind, area, lng, lat, rank]` from the 114 base
 * cities/towns and Overpass OSM elements (`out center`).
 *
 * @param {object} input
 * @param {any[]} input.sourcePlaces
 * @param {any[]} input.sourceMunicipalities
 * @param {any[]} input.osmElements
 * @param {{ findProvince: (lng: number, lat: number) => string | null, nearestProvinceWithinKm: (lng: number, lat: number, km: number) => { name: string, distanceM: number } | null }} input.regionIndex
 * @param {number} [input.maxBytes=4194304]
 * @param {number} [input.dedupMeters=300]
 * @returns {Array<[string, string, string, number, number, number]>}
 */
export function buildPlacesList({
  sourcePlaces,
  sourceMunicipalities,
  osmElements,
  regionIndex,
  maxBytes = MAX_JSON_BYTES,
  dedupMeters = DEDUP_METERS,
}) {
  const baseTowns = buildBaseTowns(sourcePlaces, sourceMunicipalities)

  // Group towns by province for fast nearest-town lookup
  /** @type {Map<string, Array<{ name: string, lng: number, lat: number }>>} */
  const townsByProvince = new Map()
  for (const t of baseTowns) {
    let list = townsByProvince.get(t.province)
    if (!list) {
      list = []
      townsByProvince.set(t.province, list)
    }
    list.push({ name: t.name, lng: t.lng, lat: t.lat })
  }

  function nearestTownInProvince(province, lng, lat) {
    const list = townsByProvince.get(province)
    if (!list || list.length === 0) return null
    let best = list[0].name
    let bestD = Infinity
    for (let i = 0; i < list.length; i++) {
      const d = distanceMeters([lng, lat], [list[i].lng, list[i].lat])
      if (d < bestD) {
        bestD = d
        best = list[i].name
      }
    }
    return best
  }

  const candidates = []

  for (const t of baseTowns) {
    candidates.push({
      name: t.name,
      kind: t.kind,
      area: t.province,
      lng: t.lng,
      lat: t.lat,
      rank: t.rank,
    })
  }

  for (const el of osmElements) {
    const cls = classifyOsmPlace(el.tags)
    if (!cls) continue

    const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat
    const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon
    if (typeof lat !== 'number' || typeof lng !== 'number') continue

    let province = regionIndex.findProvince(lng, lat)
    if (!province) {
      const near = regionIndex.nearestProvinceWithinKm(lng, lat, 2)
      if (near && near.name) province = near.name
    }
    if (!province) continue

    const town = nearestTownInProvince(province, lng, lat)
    const area = town ? `${town}, ${province}` : province

    candidates.push({
      name: el.tags.name.trim(),
      kind: cls.kind,
      area,
      lng,
      lat,
      rank: cls.rank,
    })
  }

  // Sort by rank ascending (lower rank = more important), then name
  candidates.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))

  // Deduplicate same normalized name within dedupMeters (keeping the lowest-rank / most important entry)
  /** @type {Map<string, Array<[number, number]>>} */
  const keptCoordsByName = new Map()
  /** @type {Array<[string, string, string, number, number, number]>} */
  const kept = []

  for (const c of candidates) {
    const key = normName(c.name)
    if (!key) continue
    const prev = keptCoordsByName.get(key)
    if (prev) {
      let duplicate = false
      for (let i = 0; i < prev.length; i++) {
        if (distanceMeters([c.lng, c.lat], prev[i]) <= dedupMeters) {
          duplicate = true
          break
        }
      }
      if (duplicate) continue
      prev.push([c.lng, c.lat])
    } else {
      keptCoordsByName.set(key, [[c.lng, c.lat]])
    }

    kept.push([c.name, c.kind, c.area, roundCoord(c.lng), roundCoord(c.lat), c.rank])
  }

  // Ensure serialized JSON stays under maxBytes (4 MB) by trimming least-important tail if ever needed
  while (kept.length > baseTowns.length && Buffer.byteLength(JSON.stringify(kept), 'utf8') > maxBytes) {
    kept.length = Math.max(baseTowns.length, Math.floor(kept.length * 0.92))
  }

  return kept
}
