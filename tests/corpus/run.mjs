// Runs one.ts over a folder of workbooks, each file in its own process: node tests/corpus/run.mjs [folder] [id ...]
import { execFile, execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '../..')
const [folder = join(root, 'test-files/private'), ...only] = process.argv.slice(2)
const out = join(root, 'node_modules/.corpus')
execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--ssr', 'tests/corpus/one.ts', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, stdio: 'inherit' })

const files = readdirSync(folder)
  .filter((name) => /\.xls[xmb]?$/i.test(name) && (!only.length || only.includes(name)))
  .map((name) => ({ name, path: join(folder, name), size: statSync(join(folder, name)).size }))
  .sort((a, b) => b.size - a.size)

let failed = 0
const start = (path, seconds, ...flags) =>
  new Promise((done) => execFile(process.execPath, ['--no-warnings', join(out, 'one.js'), path, ...flags], { timeout: seconds * 1000, maxBuffer: 1e7 }, (error, stdout) => done({ error, line: stdout.trim() })))
async function run({ name, path }, seconds) {
  let { error, line } = await start(path, seconds)
  // The page does the same: it stops a slow calculation and shows the stored results.
  if (error?.killed) {
    ;({ error, line } = await start(path, seconds, '--stored'))
    line += ` (stopped after ${seconds}s, then opened without calculating)`
  }
  if (error) failed++
  console.log(error ? `${name} ${error.killed ? `TIMEOUT ${seconds}s` : `CRASH ${String(error.message).split('\n').slice(1, 8).join(' ').slice(0, 300)}`}` : line)
}
async function pool(list, width, seconds) {
  const queue = [...list]
  await Promise.all(Array.from({ length: width }, async () => { for (let next = queue.shift(); next; next = queue.shift()) await run(next, seconds) }))
}
// The largest ones need more memory each.
await pool(files.filter((f) => f.size <= 20e6), 6, 40)
await pool(files.filter((f) => f.size > 20e6), 2, 90)
console.log(`${files.length} files, ${failed} failed`)
process.exitCode = failed ? 1 : 0
