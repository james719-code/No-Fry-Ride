// Runs one agy (Gemini) worker on a brief, in its own git worktree and branch.
//   node scripts/agy-run.mjs <brief-name>                    start docs/agy/<brief-name>.md
//   node scripts/agy-run.mjs <brief-name> --fix <file>       send review notes to the same worker
//   node scripts/agy-run.mjs <brief-name> --review           read-only review of the worker's diff
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const MODEL = 'gemini-4-neon-high'
const TIME_LIMIT = '25m'
const [name, flag, arg] = process.argv.slice(2)
if (!/^[\w-]+$/.test(name ?? '')) throw new Error('Usage: agy-run.mjs <brief-name> [--fix file | --review]')

const root = path.resolve(import.meta.dirname, '..')
const logs = path.join(root, '.agy')
const tree = path.join(logs, 'worktrees', name)
const branch = `agy/${name}`
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
const statePath = path.join(logs, `${name}.json`)
const briefPath = path.join(root, 'docs', 'agy', `${name}.md`)

fs.mkdirSync(path.join(logs, 'worktrees'), { recursive: true })
if (!fs.existsSync(tree)) {
  git(root, 'worktree', 'add', '-b', branch, tree, 'HEAD')
  // Share installed packages; a junction needs no admin rights on Windows.
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(tree, 'node_modules'), 'junction')
}

const rules = `You are a worker on the No-Fry Ride project. Work only inside the current directory.
Change only the files the brief allows. Never edit files under tests/ unless the brief says so.
Do not install packages, commit, push, deploy, or read credentials. Report honestly what fails.\n\n`

let prompt
let mode = 'auto'
const extra = []
if (flag === '--fix') {
  const { conversation_id } = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  extra.push('--conversation', conversation_id)
  prompt = `Review notes on your work. Fix each one, then rerun the checks.\n\n${fs.readFileSync(arg, 'utf8')}`
} else if (flag === '--review') {
  mode = 'plan'
  git(tree, 'add', '-N', '.')
  const diffPath = path.join(tree, '.agy-review.diff')
  fs.writeFileSync(diffPath, git(tree, 'diff', 'HEAD'))
  prompt = `${rules}Review only; change nothing. Read the brief below and the diff in .agy-review.diff.
List real bugs and unmet requirements, most serious first, each with file, line and a failing example. No style notes.\n\n${fs.readFileSync(briefPath, 'utf8')}`
} else {
  prompt = rules + fs.readFileSync(briefPath, 'utf8')
}

const settings = JSON.stringify({
  permissions: { allow: ['command(regex:^(npm (test|run (typecheck|lint|build|test))|npx (vitest|tsc|oxlint)|node scripts/look\\.mjs)( |$))'] },
})
const settingsPath = path.join(logs, 'worker-settings.json')
fs.writeFileSync(settingsPath, settings)

const suffix = flag ? flag.slice(1) : ''
const err = fs.openSync(path.join(logs, `${name}${suffix}.stderr.log`), 'w')
const child = spawn(
  'agy',
  ['-p', prompt, '--mode', mode, '--model', MODEL, '--output-format', 'json', '--print-timeout', TIME_LIMIT, '--settings', settingsPath, ...extra],
  { cwd: tree, stdio: ['ignore', 'pipe', err] },
)
let out = ''
child.stdout.on('data', (d) => (out += d))
child.on('close', (code) => {
  fs.rmSync(path.join(tree, '.agy-review.diff'), { force: true })
  let result
  try {
    result = JSON.parse(out)
  } catch {
    console.error(`agy exit ${code}, unreadable output:\n${out.slice(0, 2000)}`)
    process.exit(1)
  }
  fs.writeFileSync(flag === '--review' ? path.join(logs, `${name}-review.json`) : statePath, JSON.stringify(result, null, 2))
  console.log(`${result.status} in ${Math.round(result.duration_seconds)}s, ${result.usage?.total_tokens} tokens`)
  console.log(result.response || result.error)
  console.log(git(tree, 'status', '--short'))
  process.exit(result.status === 'SUCCESS' ? 0 : 1)
})
