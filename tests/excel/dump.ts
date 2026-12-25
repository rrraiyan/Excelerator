// Calculates one workbook with our engine, as it is and after a few changes, for comparison with real Excel.
// node dump.js <workbook> <output.json> [every | none], to change every input
// that reaches a result, or none. Without it, three are changed. The output holds workbook contents: keep it in a temporary folder and delete it.
import { openAsBlob, writeFileSync } from 'node:fs'
import { openEngine } from '../../src/engine/engine'
import { isResult } from '../../src/engine/graph'
import { assignTrust } from '../../src/engine/trust'
import { readBook } from '../../src/package/read'
import { type CellRef, key } from '../../src/types'

const [path, output, mode] = process.argv.slice(2)
const file = await openAsBlob(path!)
const result = await readBook(file)
if (!result.ok || result.book.big) throw new Error('not a workbook the engine calculates')
const { book } = result
const engine = await openEngine(new Uint8Array(await file.arrayBuffer()), book)
if (!engine.calculated) throw new Error('not calculated')
const trust = assignTrust(book, engine)
const results: CellRef[] = []
const inputs: { ref: CellRef; value: number }[] = []
for (const sheet of book.sheets)
  for (const cell of sheet.cells) {
    const ref = { sheet: sheet.name, row: cell.row, col: cell.col }
    if (isResult(cell)) results.push(ref)
    else if (typeof cell.value === 'number') inputs.push({ ref, value: cell.value })
  }
const values = () => results.map((r) => engine.get(r))
const base = values()

// Inputs that reach the most, a middling and a small number of results, out of a spread of up to 150.
const step = Math.max(1, Math.floor(inputs.length / 150))
const reach = (mode === 'none' ? [] : inputs)
  .filter((_, i) => i % step === 0)
  .map((input) => ({ ...input, count: engine.graph.downstream([input.ref]).length }))
  .filter((i) => i.count > 0)
  .sort((a, b) => b.count - a.count)
const chosen = mode === 'none' ? [] : mode === 'every' ? reach : [...new Set([reach[0], reach[Math.floor(reach.length / 2)], reach.at(-1)])].filter((i) => i !== undefined)
const changes = chosen.map(({ ref, value }, i) => {
  const to = [value ? value * 1.1 : 1, value ? 0 : 5, value ? -value : -3][i % 3]!
  engine.set([{ ref, value: to }])
  engine.calculate()
  const { cells, complete } = engine.affected([ref])
  const affected = new Set(cells.map(key))
  const change = { ref, from: value, to, values: values(), affected: results.map((r) => (affected.has(key(r)) ? 1 : 0)), complete }
  engine.reset()
  return change
})
writeFileSync(output!, JSON.stringify({ level: engine.level, results: results.map((r) => [r.sheet, r.row, r.col]), trust: results.map((r) => trust.get(key(r))), base, changes }))
process.exit()
