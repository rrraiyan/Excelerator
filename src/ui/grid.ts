// How wide the columns of a grid are, and what was read of each sheet.
import type { GridCell, Overview, Trust } from '../types'

/** Sizes in pixels. A column is as wide as what stands in it, within these. */
export const NARROWEST = 72
/** A column that holds a number. */
const NARROWEST_NUMBERS = 96
export const WIDEST = 280
/** On a grid narrower than `MIDDLE_GRID`, and than `NARROW_GRID`. */
export const WIDEST_MIDDLE = 200
export const WIDEST_NARROW = 160
export const MIDDLE_GRID = 700
export const NARROW_GRID = 500
/** The padding and border of a cell, and a little to spare. */
export const PADDING = 24
/** The padding and border alone, past which a value does not fit. */
export const EDGES = 21
/** The size of the words under a value, in rem, as in styles/sheet.css. */
const SMALL = 0.75
/** A row is taller when words have to stand under the values. */
export const HEAD_HEIGHT = 32
export const ROW = 36
export const TALL_ROW = 48
/** Browsers cap the height of an element, Firefox near 17 million pixels, and half that at a zoom of 400 %. Longer sheets are scrolled at a faster rate. */
export const MAX_HEIGHT = 8_000_000
/** Rows are asked for in runs of this many, and this many runs of a sheet are kept. */
export const CHUNK = 100
export const KEPT = 50
export const EXTRA = 3

export const WORDS: Record<Exclude<Trust, 'matched'>, string> = { mismatch: 'not confirmed', random: 'may change by itself', nostored: 'no result stored', unchecked: 'not checked' }

/** A run of rows. `filled` gives the columns of each row that hold something, from the left. `tried` is the try they were read during. */
type Chunk = { tried: number; cells: Map<string, GridCell>; filled: Map<number, number[]> }
/** `widths` of the columns that need room, set once from the first rows that give any. */
type Kept = { chunks: Map<number, Chunk>; widths?: Map<number, number> }
/** What was read of each sheet. Keyed by the list of sheets, which is new for each file. */
const read = new WeakMap<Overview['sheets'], Map<string, Kept>>()

export function keptOf(sheets: Overview['sheets'], name: string): Kept {
  let file = read.get(sheets)
  if (!file) read.set(sheets, (file = new Map()))
  let kept = file.get(name)
  if (!kept) file.set(name, (kept = { chunks: new Map() }))
  return kept
}

export function filledCols(found: GridCell[]) {
  const rows = new Map<number, number[]>()
  for (const { row, col } of found) {
    if (!rows.has(row)) rows.set(row, [])
    rows.get(row)!.push(col)
  }
  return rows
}

/** Whether a cell shows a tried value beside the one of the file. */
export const isTried = ({ now, unsure, trust }: GridCell) => (now !== undefined || !!unsure) && trust !== 'nostored'

/** The words under a value: its state, unless that is said once for all, and whether it looks as in Excel. */
export const wordsOf = ({ trust, rough, unsure }: GridCell, once: Trust | undefined) =>
  [unsure && trust !== 'nostored' ? 'Excel may differ' : !once && trust && trust !== 'matched' && trust !== 'nostored' && WORDS[trust], rough && 'not as in Excel'].filter(Boolean).join(', ')

/** How wide a text is in the fonts of the grid, as a value or as the words under one, at the usual size. `zoom` and `page` say how much larger the cells and the whole page are now. */
export function measurer(grid: Element, zoom: number, page: number) {
  const context = document.createElement('canvas').getContext('2d')!
  const { fontSize, fontFamily } = getComputedStyle(grid)
  const small = `${(parseFloat(getComputedStyle(document.documentElement).fontSize) / page) * SMALL}px`
  const usual = `${parseFloat(fontSize) / zoom / page}px`
  return (text: string, words = false) => {
    context.font = `${words ? small : usual} ${fontFamily}`
    // A text longer than this is wider than any column. The grid gives every digit the width of a 0.
    return context.measureText(text.slice(0, 100).replace(/\d/g, '0')).width
  }
}

/** How wide each column has to be for these cells. A text with an empty cell to its right runs on instead, unless it is in the `last` column in use. */
export function widthsOf(found: GridCell[], once: Trust | undefined, last: number, measure: ReturnType<typeof measurer>) {
  const widths = new Map<number, number>()
  for (const [i, cell] of found.entries()) {
    const after = found[i + 1]
    if (!cell.number && cell.col !== last && !(after?.row === cell.row && after.col === cell.col + 1)) continue
    const words = wordsOf(cell, once)
    const value = isTried(cell) ? Math.max(measure(cell.text, true), measure(cell.now ?? '')) : measure(cell.text)
    const needed = Math.ceil(Math.max(value, words ? measure(words, true) : 0)) + PADDING
    widths.set(cell.col, Math.min(WIDEST, Math.max(needed, widths.get(cell.col) ?? NARROWEST, cell.number ? NARROWEST_NUMBERS : NARROWEST)))
  }
  return widths
}

/** The state that every result of the workbook shares, when it is worth saying once for all of them. */
export function shared({ level, results, formulas }: Overview): Exclude<Trust, 'matched'> | undefined {
  if (!formulas) return undefined
  if (level === 'big') return 'unchecked'
  const states = Object.keys(results) as Trust[]
  return states.length === 1 && states[0] !== 'matched' ? states[0] : undefined
}
