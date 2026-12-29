import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pack, packHeights, packRoads, unpack } from '@/core/pack'

const same = (a: ArrayBuffer, b: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0

describe('packing road files', () => {
  it('gives back the same bytes, at the limits of each number size', () => {
    const wide = new Int32Array([7, 0, -1, 2147483647, -2147483648, 5, 2147483647, 3])
    const bytes = new Uint8Array(wide.buffer)
    for (const delta of [true, false]) {
      expect(same(unpack(pack(bytes, { prefix: 4, columns: [{ count: 6, width: 4, delta }] })), bytes)).toBe(true)
    }
    const narrow = new Uint8Array(new Uint16Array([0, 0, 0, 65535, 0, 32768, 1, 40000]).buffer)
    expect(same(unpack(packHeights(narrow)), narrow)).toBe(true)
  })

  it.runIf(fs.existsSync('public/map/roads.bin'))('gives back the real road files exactly', () => {
    const roads = new Uint8Array(fs.readFileSync('public/map/roads.bin'))
    expect(same(unpack(packRoads(roads)), roads)).toBe(true)
    const heights = new Uint8Array(fs.readFileSync('public/map/road-heights.bin'))
    expect(same(unpack(packHeights(heights)), heights)).toBe(true)
  })
})
