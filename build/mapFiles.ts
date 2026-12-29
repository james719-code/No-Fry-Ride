import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'
import { packHeights, packRoads } from '../src/core/pack.ts'

/** Folders in public/ whose files are cached for a year; public/_headers lists the same ones. */
const VERSIONED = ['map', 'landing', 'fonts']

const PACKED = [
  ['roads', packRoads],
  ['road-heights', packHeights],
] as const

/** A short code that changes whenever any file in the folder changes. */
function versionOf(folder: string): string {
  if (!fs.existsSync(folder)) return ''
  const hash = createHash('sha256')
  const files = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .sort()
  for (const file of files) {
    const full = path.join(folder, file)
    if (fs.statSync(full).isFile()) hash.update(file).update('\0').update(fs.readFileSync(full))
  }
  return hash.digest('hex').slice(0, 10)
}

/** Versions the files in public/ for caching, and ships the road files packed. */
export function mapFiles(): Plugin {
  let outDir = ''
  return {
    name: 'map-files',
    config: (_, { command }) => ({
      define: {
        __ASSET_VERSIONS__: JSON.stringify(
          command === 'build' ? Object.fromEntries(VERSIONED.map((name) => [name, versionOf(`public/${name}`)])) : {},
        ),
      },
    }),
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      for (const [name, pack] of PACKED) {
        const raw = path.join(outDir, 'map', `${name}.bin`)
        if (!fs.existsSync(raw)) continue
        const packed = pack(new Uint8Array(fs.readFileSync(raw)))
        fs.writeFileSync(path.join(outDir, 'map', `${name}.pack.gz`), gzipSync(packed, { level: 9 }))
        fs.rmSync(raw)
      }
    },
  }
}
