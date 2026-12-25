// Compares our results with the ones Excel stored, cell by cell.
import { breaksInExcel } from '../package/refs'
import { type CellRef, key, type RawBook, sameValue, type Trust } from '../types'
import { type Engine, knowsFunction } from './engine'
import { isResult } from './graph'

export { sameValue }

export function assignTrust(book: RawBook, engine: Engine): Map<string, Trust> {
  const trust = new Map<string, Trust>()
  const broken: CellRef[] = []
  for (const sheet of book.sheets)
    for (const cell of sheet.cells) {
      if (!isResult(cell)) continue
      const ref = { sheet: sheet.name, row: cell.row, col: cell.col }
      if (breaksInExcel(engine.graph.functions(ref))) broken.push(ref)
      let state: Trust
      if (cell.value === undefined) state = 'nostored'
      else if (!engine.calculated) state = 'unchecked'
      else state = [...(engine.graph.functions(ref) ?? [])].every(knowsFunction) && sameValue(cell.value, engine.get(ref)) ? 'matched' : 'mismatch'
      trust.set(key(ref), state)
    }
  if (!engine.calculated) return trust
  const { random, downstream } = engine.graph
  // Excel will turn these into #NAME?, and everything that reads them.
  for (const ref of downstream(broken)) if (trust.get(key(ref)) === 'matched') trust.set(key(ref), 'mismatch')
  for (const ref of [...random, ...downstream(random)]) if (trust.has(key(ref)) && trust.get(key(ref)) !== 'nostored') trust.set(key(ref), 'random')
  return trust
}
