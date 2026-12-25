// Finds cells and sheets by the words and numbers a person types.
import { isResult } from '../engine/graph'
import { key, type CellRef, type RawBook, type RawCell, type RawSheet, type Value } from '../types'
import { shown } from './format'
import { labelFor, namedBy } from './labels'

type Result = { sheets: string[]; cells: { sheet: string; cell: RawCell }[]; more: boolean; partly?: true }
/** `main` come first, and typed texts last. `newer` says whether another search has been asked for, which ends this one. `now` gives what a cell shows while numbers are tried, where that is another value than the file's. `allow` says which cells count, and `sheet` is the only one to look at. */
type Options = { main: CellRef[]; corrections: Record<string, string>; newer: () => boolean; now?: (id: string) => { text: string; value: Value | undefined } | undefined; allow?: ((sheet: string, cell: RawCell) => boolean) | undefined; sheet?: string | undefined }

const MOST = 8
/** With only some cells asked for, a person goes through a list. */
const MOST_ALLOWED = 30
const MOST_SHEETS = 5
/** Each piece of work is shorter than this, so that other asks are answered in between. All times are in milliseconds. */
const SLICE = 30
const LIMIT = 3000
const bare = (text: string) => text.replace(/[\s,]/g, '')
/** What can stand before the first digit of a shown number: currency signs, a minus and a bracket. */
const BEFORE = /^[\p{Sc}(-]+/u

export async function find(book: RawBook, text: string, { main, corrections, newer, now: nowOf, allow, sheet: only }: Options): Promise<Result> {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  // Signs in front are passed over, as in what is shown. A minus or a bracket asks for what is below zero.
  const typed = bare(text)
  const signs = BEFORE.exec(typed)?.[0] ?? ''
  const negative = /[(-]/.test(signs)
  const digits = typed.slice(signs.length).replace(signs.includes('(') ? /\)$/ : '', '')
  const number = /^(\d+(\.\d*)?|\.\d+)%?$/.test(digits)
  // A big book keeps only its first rows.
  const found: Result = { sheets: [], cells: [], more: false, ...(book.big && { partly: true as const }) }
  if (!words.length && !allow) return found
  const inside = book.sheets.filter((s) => only === undefined || s.name === only)
  // A filter asks for cells.
  const sheets = allow || only !== undefined ? [] : book.sheets.map((s) => s.name).filter((name) => words.every((w) => name.toLowerCase().includes(w)))
  found.sheets = sheets.slice(0, MOST_SHEETS)
  found.more = sheets.length > MOST_SHEETS

  const starts = (value: Value | undefined, text: () => string) => typeof value === 'number' && (!negative || value < 0) && bare(text()).replace(BEFORE, '').startsWith(digits)
  function matches(sheet: RawSheet, cell: RawCell) {
    if ((cell.value === '' && !isResult(cell)) || (allow && !allow(sheet.name, cell))) return false
    const ref = { sheet: sheet.name, row: cell.row, col: cell.col }
    const now = nowOf?.(key(ref))
    if (number && (starts(cell.value, () => shown(book, cell.value!, cell.numFmt).value) || (now && starts(now.value, () => now.text)))) return true
    const name = sheet.name.toLowerCase()
    const texts = [cell.value, now?.value].flatMap((value) => (typeof value === 'string' ? [value.toLowerCase()] : []))
    const missing = words.filter((w) => !name.includes(w) && !texts.some((text) => text.includes(w)))
    if (!missing.length) return true
    const label = labelFor(book, ref, corrections)
    // An address stands in for a label that is not there.
    if (label.source === 'none') return false
    const called = label.text.toLowerCase()
    return missing.every((w) => called.includes(w))
  }

  const isText = (cell: RawCell) => typeof cell.value === 'string' && !isResult(cell)
  /** The texts that name a number of the list. They would say the same again. */
  const names = new Set<string>()
  const first = new Set<RawCell>()
  function* candidates() {
    for (const ref of main) {
      const sheet = inside.find((s) => s.name === ref.sheet)
      const cell = sheet?.cells.find((c) => c.row === ref.row && c.col === ref.col)
      if (!sheet || !cell) continue
      first.add(cell)
      yield [sheet, cell] as const
    }
    // A typed text is most often the name of a number, which is what a person looks for.
    for (const texts of [false, true])
      for (const sheet of inside) for (const cell of sheet.cells) if (texts === isText(cell) && !first.has(cell)) yield [sheet, cell] as const
  }

  const started = performance.now()
  let paused = started
  for (const [sheet, cell] of candidates()) {
    const now = performance.now()
    if (now - started > LIMIT) {
      found.partly = true
      break
    }
    if (now - paused > SLICE) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (newer()) throw new DOMException('A newer search was asked for', 'AbortError')
      paused = performance.now()
    }
    const ref = { sheet: sheet.name, row: cell.row, col: cell.col }
    if (names.has(key(ref)) || !matches(sheet, cell)) continue
    if (found.cells.length === (allow ? MOST_ALLOWED : MOST)) {
      found.more = true
      break
    }
    found.cells.push({ sheet: sheet.name, cell })
    if (!isText(cell)) for (const name of namedBy(book, ref)) names.add(key(name))
  }
  return found
}
