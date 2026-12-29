// Keeps the finished map files (public/map) in Cloudflare R2 instead of Git, which would hold on
// to every old version. The deploy workflow downloads them and ships them with the site.
//
//   npm run map:upload      after rebuilding the map; then commit data/map-version.json
//   npm run map:download    fetches the version named in data/map-version.json
//
// Add `-- --local` to try either one on this computer without touching Cloudflare.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'

const BUCKET = 'no-fry-ride-maps'
const VERSION_FILE = 'data/map-version.json'
const ARCHIVE = 'data/work/map-data.tar.gz'

const [action, ...flags] = process.argv.slice(2)
const place = flags.includes('--local') ? '--local' : '--remote'

const run = (program, args) => execFileSync(program, args, { stdio: 'inherit' })
const r2 = (verb, key) =>
  run(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'r2', 'object', verb, `${BUCKET}/${key}`, '--file', ARCHIVE, place])
const checksum = () => createHash('sha256').update(fs.readFileSync(ARCHIVE)).digest('hex')

fs.mkdirSync('data/work', { recursive: true })

if (action === 'upload') {
  run('tar', ['-czf', ARCHIVE, '-C', 'public', 'map'])
  const sha256 = checksum()
  const key = `map-${sha256.slice(0, 10)}.tar.gz`
  r2('put', key)
  fs.writeFileSync(VERSION_FILE, `${JSON.stringify({ key, sha256 }, null, 2)}\n`)
  console.log(`Uploaded ${key}. Now commit ${VERSION_FILE}.`)
} else if (action === 'download') {
  if (!fs.existsSync(VERSION_FILE)) throw new Error(`No ${VERSION_FILE} yet: run "npm run map:upload" first and commit it.`)
  const { key, sha256 } = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'))
  r2('get', key)
  if (checksum() !== sha256) throw new Error(`${key} is damaged or is not the version in ${VERSION_FILE}.`)
  run('tar', ['-xzf', ARCHIVE, '-C', 'public'])
} else {
  throw new Error('Use "npm run map:upload" or "npm run map:download".')
}
