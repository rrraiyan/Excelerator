// Opens one workbook as the page does, asks what a person would ask, and prints one line of JSON. For public test files.
// With --quiet it prints no formulas or values, only counts and function names.
import { openAsBlob } from 'node:fs'
import { openEngine } from '../../src/engine/engine'
import { initializeWasm, Workbook } from 'formualizer'
import { Refused } from '../../src/package/zip'
import { assignTrust } from '../../src/engine/trust'
import { readBook } from '../../src/package/read'
import { type CellRef, key, type Overview, type WorkerRequest, type WorkerResponse } from '../../src/types'

// A refusal says nothing about its cause to the person, so it is caught here as it is made.
const causes: string[] = []
Object.setPrototypeOf(Refused, class extends Error { constructor(message: string) { super(message); causes.push(message) } })

const [path, ...flags] = process.argv.slice(2)
const quiet = flags.includes('--quiet')
const calculate = !flags.includes('--stored')
const started = performance.now()
const posted: WorkerResponse[] = []
const self = { crypto, performance, postMessage: (r: WorkerResponse) => posted.push(r) } as { onmessage?: (event: { data: WorkerRequest }) => Promise<void> }
Object.assign(globalThis, { self })
await import('../../src/worker')
let id = 0
const send = async (request: { file: Blob; calculate: boolean } | { ask: Extract<WorkerRequest, { ask: unknown }>['ask'] }) => {
  await self.onmessage!({ data: { id: ++id, ...request } as WorkerRequest })
  return posted.at(-1)!
}
const file = await openAsBlob(path!)
const opened = await send({ file, calculate })
const out: Record<string, unknown> = {}
const errors: string[] = []
if ('error' in opened) out.state = 'ERROR', errors.push(`open: ${opened.error}`)
else if (!('opened' in opened)) out.state = 'NOTHING'
else if ('refusal' in opened.opened) out.state = `refused ${opened.opened.refusal.code}`, (out.cause = causes.at(-1))
else {
  const overview: Overview = opened.opened.overview
  Object.assign(out, { state: overview.level, untried: overview.untried, results: overview.results, formulas: overview.formulas, sheets: overview.sheets.length, main: overview.main?.length, macros: overview.macros || undefined })
  const ask = async (a: Parameters<typeof send>[0] & { ask: unknown }) => {
    const r = await send(a)
    if ('error' in r) errors.push(`${(a.ask as { type: string }).type}: ${r.error}`)
    return 'answer' in r ? (r.answer as any) : undefined
  }
  for (const sheet of overview.sheets.slice(0, 6)) {
    const rows = await ask({ ask: { type: 'rows', sheet: sheet.name, from: 1, to: 60 } })
    for (const kind of ['result', 'typed']) {
      const cell = rows?.find((c: { kind: string }) => c.kind === kind)
      if (cell) await ask({ ask: { type: 'cell', ref: { sheet: sheet.name, row: cell.row, col: cell.col } } })
    }
  }
  for (const m of overview.main ?? []) await ask({ ask: { type: 'cell', ref: m.ref } }), await ask({ ask: { type: 'moves', ref: m.ref } })
  await ask({ ask: { type: 'find', text: 'total' } })
  if (!overview.untried) {
    const inputs = await ask({ ask: { type: 'inputs' } })
    const first = inputs?.[0] ?? undefined
    if (first) {
      const ref: CellRef = { sheet: first.sheet, row: first.area.r1, col: first.area.c1 }
      const cell = await ask({ ask: { type: 'cell', ref } })
      if (cell?.tryable) {
        const tried = await ask({ ask: { type: 'try', edits: [{ ref, value: cell.tryable.value * 1.1 + 1 }], of: ref } })
        out.tried = tried && ('cannot' in tried ? 'CANNOT' : { moved: tried.moved, unsure: tried.unsure })
      }
    }
  }
  if (overview.untried === 'failed' && calculate) {
    await initializeWasm()
    try { Workbook.fromXlsxBytes(new Uint8Array(await file.arrayBuffer())).evaluateAll() } catch (e) { out.cause = String(e).slice(0, 200) }
  }
  const wrong = overview.results.mismatch
  if (wrong && calculate) {
    const read = await readBook(file)
    if (read.ok && !read.book.big) {
      const engine = await openEngine(new Uint8Array(await file.arrayBuffer()), read.book, { save: false })
      const bad = new Map<string, CellRef>()
      const trust = assignTrust(read.book, engine)
      for (const s of read.book.sheets) for (const c of s.cells) if (trust.get(key({ sheet: s.name, row: c.row, col: c.col })) === 'mismatch') bad.set(key({ sheet: s.name, row: c.row, col: c.col }), { sheet: s.name, row: c.row, col: c.col })
      const follows = new Set([...bad.values()].slice(0, 5000).flatMap((r) => engine.graph.readers(r).filter((x) => key(x) !== key(r)).map(key)))
      const roots = new Map<string, { n: number; example?: string }>()
      for (const s of read.book.sheets)
        for (const c of s.cells) {
          const k = key({ sheet: s.name, row: c.row, col: c.col })
          if (!bad.has(k) || follows.has(k)) continue
          const ours = engine.get({ sheet: s.name, row: c.row, col: c.col })
          const show = (v: unknown) => (v && typeof v === 'object' ? (v as { error: string }).error : quiet ? typeof v : JSON.stringify(v))
          const name = `${[...(engine.graph.functions({ sheet: s.name, row: c.row, col: c.col }) ?? [])].sort().join('+') || 'plain'} ${quiet ? `${show(c.value)}>${show(ours)}` : ''}`.trim()
          const found = roots.get(name) ?? { n: 0, example: quiet
            ? `=${(c.formula ?? '(array)').replace(/"[^"]*"/g, '""').replace(/'[^']*'!/g, 'S!').slice(0, 160)}`
            : `R${c.row}C${c.col} =${(c.formula ?? '(array)').slice(0, 160)} | excel ${show(c.value)} | ours ${show(ours)}` }
          found.n++
          roots.set(name, found)
        }
      out.roots = [...roots].sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([fn, r]) => ({ fn, ...r }))
      engine.close()
    }
  }
}
if (errors.length) out.errors = [...new Set(errors)].slice(0, 5)
out.s = +((performance.now() - started) / 1000).toFixed(1)
console.log(JSON.stringify(out))
