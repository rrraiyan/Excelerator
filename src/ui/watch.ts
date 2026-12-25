// The numbers a person keeps in view while trying others. The main results are among them until they are taken off.
import { type CellRef, key, type MainResult } from '../types'

type Marks = Record<string, string>

/** The cell of a key, or nothing where storage held something else. */
function cellOf(id: string): CellRef | undefined {
  try {
    const [sheet, row, col] = JSON.parse(id) as unknown[]
    if (typeof sheet === 'string' && Number.isInteger(row) && Number.isInteger(col)) return { sheet, row: row as number, col: col as number }
  } catch {
    // Not a key of ours.
  }
  return undefined
}

/** The main results first, then the others in the order they were added. */
export function watchedIn(marks: Marks, main: MainResult[]): CellRef[] {
  const own = main.map(({ ref }) => ref).filter((ref) => marks[key(ref)] !== 'no')
  const ids = new Set(main.map(({ ref }) => key(ref)))
  const added = Object.entries(marks).flatMap(([id, mark]) => (mark === 'yes' && !ids.has(id) ? (cellOf(id) ?? []) : []))
  return [...own, ...added]
}

/** What to store for a number that is put on the list or taken off. Nothing where that is what holds anyway. */
export function markFor(id: string, on: boolean, main: MainResult[]) {
  const isMain = main.some(({ ref }) => key(ref) === id)
  return on === isMain ? '' : on ? 'yes' : 'no'
}
