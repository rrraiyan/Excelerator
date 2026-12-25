// node tests/corpus/public.mjs <folder> [--quiet]: deep.ts over all workbooks of a folder, each in its own process.
import { execFile, execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
const root = join(import.meta.dirname, '../..'), [folder, ...flags] = process.argv.slice(2), quiet = flags.includes('--quiet')
const out = join(root, 'node_modules/.corpus-deep')
execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--ssr', 'tests/corpus/deep.ts', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, stdio: 'inherit' })
const files = readdirSync(folder, { recursive: true }).map(String).filter((f) => /\.xls[xm]$/i.test(f) && statSync(join(folder, f)).isFile()).sort()
const states = {}, functions = {}, all = [], queue = files.map((f, i) => [f, i])
const start = (f, more, s) => new Promise((done) => execFile(process.execPath, ['--no-warnings', join(out, 'deep.js'), join(folder, f), ...flags, ...more], { timeout: s * 1000, maxBuffer: 1e7 }, (error, stdout, stderr) => done({ error, line: stdout.trim(), stderr })))
async function one([f, i]) {
  let r = await start(f, [], 40), late = ''
  if (r.error?.killed) (late = 'SLOW ', r = await start(f, ['--stored'], 40))
  const name = quiet ? `file ${i}` : relative('.', f)
  let d
  try { d = JSON.parse(r.line.split('\n').at(-1)) } catch { d = { state: r.error?.killed ? 'TIMEOUT' : 'CRASH', errors: [quiet ? 'crash' : String(r.stderr || r.error?.message).split('\n').filter((l) => /Error|error|panick/.test(l)).slice(0, 2).join(' | ').slice(0, 300)] } }
  const state = late + d.state
  states[state] = (states[state] ?? 0) + 1
  for (const x of d.roots ?? []) (functions[x.fn] ??= { files: 0, cells: 0 }), functions[x.fn].files++, (functions[x.fn].cells += x.n)
  all.push(d)
  if (late || d.cause || d.errors || d.roots || /ERROR|CRASH|TIMEOUT|NOTHING|refused/.test(d.state) || d.tried === 'CANNOT') console.log(name, JSON.stringify({ ...d, state }))
}
await Promise.all(Array.from({ length: 4 }, async () => { for (let n = queue.shift(); n; n = queue.shift()) await one(n) }))
const total = {}
for (const d of all) for (const [k, v] of Object.entries(d.results ?? {})) total[k] = (total[k] ?? 0) + v
const untried = {}
for (const d of all) if (d.state && !/refused|CRASH|ERROR/.test(d.state)) untried[d.untried ?? 'can try'] = (untried[d.untried ?? 'can try'] ?? 0) + 1
console.log('=== SUMMARY', files.length, 'files', JSON.stringify(states)); console.log('RESULTS', JSON.stringify(total), 'TRY', JSON.stringify(untried), 'MACROS', all.filter((d) => d.macros).length)
console.log('ROOTS'); for (const [f, n] of Object.entries(functions).sort((a, b) => b[1].files - a[1].files || b[1].cells - a[1].cells).slice(0, 60)) console.log(`${n.files} files ${n.cells} cells  ${f}`)
