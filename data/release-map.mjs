// Puts the finished map files (public/map, too big for Git) on a GitHub release, where the deploy
// workflow picks them up. Run after rebuilding the map, then commit data/map-release.json.
//
//   npm run map:release             packs, uploads, and writes data/map-release.json
//   npm run map:release -- --pack   only packs, to look at the file first
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'

const FILE = 'map-data.tar.gz'
const DIR = 'data/work'

fs.mkdirSync(DIR, { recursive: true })
execFileSync('tar', ['-czf', `${DIR}/${FILE}`, '-C', 'public', 'map'], { stdio: 'inherit' })
const bytes = fs.readFileSync(`${DIR}/${FILE}`)
const sha256 = createHash('sha256').update(bytes).digest('hex')
const tag = `map-${sha256.slice(0, 10)}`
console.log(`${DIR}/${FILE}: ${(bytes.length / 1e6).toFixed(1)} MB, ${tag}`)

if (!process.argv.includes('--pack')) {
  const notes = 'Map files for the site. Sources and licences are listed in the README.'
  execFileSync('gh', ['release', 'create', tag, `${DIR}/${FILE}`, '--title', `Map data ${tag}`, '--notes', notes, '--latest=false'], { stdio: 'inherit' })
  fs.writeFileSync('data/map-release.json', `${JSON.stringify({ tag, sha256 }, null, 2)}\n`)
  console.log('Now commit data/map-release.json.')
}
