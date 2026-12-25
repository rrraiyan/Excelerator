// Opens one workbook and prints one line. With --stored it skips calculation, as the page does after its time limit.
// Never prints contents, only ids and counts.
import { openAsBlob } from 'node:fs'
import { basename } from 'node:path'
import { openEngine } from '../../src/engine/engine'
import { isResult } from '../../src/engine/graph'
import { assignTrust, sameValue } from '../../src/engine/trust'
import { readBook } from '../../src/package/read'
import type { Trust } from '../../src/types'

const [path, stored] = process.argv.slice(2)
if (path) {
  const started = performance.now()
  const line = [basename(path)]
  const seconds = () => `${((performance.now() - started) / 1000).toFixed(1)}s`
  const file = await openAsBlob(path)
  const result = await readBook(file)
  if (!result.ok) line.push('refused', result.refusal.code)
  else if (result.book.big) line.push('big', `cells=${result.book.cellCount}`)
  else {
    const { book } = result
    const engine = await openEngine(new Uint8Array(await file.arrayBuffer()), book, { calculate: stored !== '--stored' })
    const counts: Partial<Record<Trust, number>> = {}
    for (const state of assignTrust(book, engine).values()) counts[state] = (counts[state] ?? 0) + 1
    // Typed cells must read the same in our reader and in the engine.
    let typed = 0
    let differ = 0
    if (engine.calculated)
      for (const sheet of book.sheets)
        for (const cell of sheet.cells) {
          if (isResult(cell)) continue
          typed++
          if (!sameValue(cell.value ?? null, engine.get({ sheet: sheet.name, row: cell.row, col: cell.col }))) differ++
        }
    line.push(engine.level, `calculated=${engine.calculated}`, ...Object.entries(counts).map(([state, n]) => `${state}=${n}`), `typed=${typed}`, `typed-differ=${differ}`)
    engine.close()
  }
  console.log(line.join(' '), seconds())
}
