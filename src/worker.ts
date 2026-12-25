import { findThings, looksUpCells, namedSheets, otherAreas, wordsOfOne } from './analysis/findings'
import { breakdown, sourceOf, type Term } from './analysis/breakdown'
import { find } from './analysis/find'
import { formatKind, isPercentFormat, oneSection, shown, shownFormula } from './analysis/format'
import { grouped } from './analysis/groups'
import { areaAddress, areaName, explain, labelFor, rowsOf, sheetPrefix } from './analysis/labels'
import { buildMap, buildTour, profileLists, suggestResults } from './analysis/structure'
import { buildGraph, type Graph, isResult } from './engine/graph'
import { type Area, columnLetters, listRefs, parseArea, toPattern } from './package/refs'
import type { Changed, Trial } from './engine/tried'
import { CANNOT, CHANGED, key, type Ask, type Breakdown, type CellRef, type Edit, type Explained, FAILED_REASON, MISSING_REASON, type Found, type GridCell, type Group, type Groups, type Input, type Kind, type Level, type Line, type Listed, type MainResult, type Moves, type Next, type Only, type Opened, type Overview, type Progress, type RawBook, type RawCell, type RawSheet, type Renamed, sheetTitle, type Show, type Target, type Tried, type Trust, type Untried, type Used, type Value, type WorkerRequest, type WorkerResponse } from './types'

/** A big book is read again in blocks of this many rows, and the last few blocks are kept. */
const BLOCK = 1000
const KEPT_BLOCKS = 8
/** The cells listed of a block. */
const LISTED = 50
const UNREAD = 'open it to see its value'
/** A calculation slower than this, in milliseconds, is not repeated for trying numbers. */
const SLOW = 5000
/** Results told as what a number changes when none of the watched ones moves. */
const NEAREST = 3
/** Typed numbers offered for trying, and the milliseconds spent on finding them. */
const INPUTS = 12
const LOOKING = 500

/** The cells of a sheet or block by row, each row from left to right. */
type Rows = Map<number, RawCell[]>
function byRow(cells: RawCell[]): Rows {
  const rows: Rows = new Map()
  for (const cell of cells) {
    const row = rows.get(cell.row)
    if (row) row.push(cell)
    else rows.set(cell.row, [cell])
  }
  for (const row of rows.values()) row.sort((a, b) => a.col - b.col)
  return rows
}

/** `grid`, `asked` and `map`: the newest ask for rows, for a cell or a list, and the same from the map, waits for it. */
type Block = { rows?: Rows; promise: Promise<Rows>; stop: AbortController; grid: boolean; asked: boolean; map: boolean }

/** The workbook that is open. */
type Held = {
  file: Blob
  book: RawBook
  trust: Map<string, Trust>
  results: CellRef[] | null
  corrections: Record<string, string>
  /** Built once for each sheet, when first asked for. */
  index: Map<string, { rows: Rows; order: number[] }>
  /** Of a big book only, oldest first. */
  blocks: Map<string, Block>
  /** None for a big book, which does not keep all the formulas. */
  graph: Graph | undefined
  /** Some links between cells cannot be seen. */
  unseen: boolean
  /** What charts, lists of choices, colour rules and names read. Listed when first asked for. */
  others?: Area[]
  /** Why no number can be tried, where none can. */
  untried?: Untried
  /** The engine for trying numbers, opened at the first try. */
  trial?: Promise<Trial>
  /** What the tried numbers change, by cell. Empty when nothing is tried. */
  changed: Map<string, Changed>
  /** The numbers tried, and the values they lead to where those are sure. */
  edits: Edit[]
  values: Map<string, Value>
  /** How many searches have been asked for. */
  finds: number
  /** The numbers kept in view while others are tried. */
  watch: CellRef[]
  /** The numbers worth trying first, once they were asked for. */
  inputs?: { ref: CellRef; moves: number; toResult?: true }[]
}

function indexOf(held: Held, sheet: string) {
  let index = held.index.get(sheet)
  if (!index) {
    const rows = byRow(held.book.sheets.find((s) => s.name === sheet)!.cells)
    held.index.set(sheet, (index = { rows, order: [...rows.keys()].sort((a, b) => a - b) }))
  }
  return index
}

const blockId = (sheet: string, k: number) => JSON.stringify([sheet, k])

/** The `k`th block of rows of a big book, counted from 0. */
function block(held: Held, sheet: string, k: number): Promise<Rows> {
  const id = blockId(sheet, k)
  let found = held.blocks.get(id)
  if (found) {
    held.blocks.delete(id)
    held.blocks.set(id, found)
    return found.promise
  }
  const stop = new AbortController()
  const made = { stop, grid: false, asked: false, map: false } as Block
  made.promise = import('./package/read')
    .then(({ readAgain, readRows }) => readAgain(held.file, held.book, () => readRows(held.file, held.book, sheet, k * BLOCK + 1, (k + 1) * BLOCK, stop.signal)))
    .then(
      (cells) => {
        made.rows = byRow(cells)
        const done = [...held.blocks].filter(([, b]) => b.rows)
        for (const [old] of done.slice(0, -KEPT_BLOCKS)) held.blocks.delete(old)
        return made.rows
      },
      (error) => {
        if (held.blocks.get(id) === made) held.blocks.delete(id)
        throw error
      },
    )
  held.blocks.set(id, made)
  return made.promise
}

/** Says what the newest ask of one kind waits for, and ends the reads nobody waits for: they would only keep newer ones waiting. */
function waitFor(held: Held, by: 'grid' | 'asked' | 'map', ids: string[]) {
  for (const [id, b] of held.blocks) {
    b[by] = ids.includes(id)
    if (!b.rows && !b.grid && !b.asked && !b.map) {
      b.stop.abort()
      held.blocks.delete(id)
    }
  }
}

/** A block for a cell or a list. */
function askedBlock(held: Held, sheet: string, k: number, map?: true) {
  const rows = block(held, sheet, k)
  waitFor(held, map ? 'map' : 'asked', [blockId(sheet, k)])
  return rows
}

/** The rows a big book kept, plus the one of this cell, so that it can be named and explained. */
function around(held: Held, ref: CellRef, row: RawCell[]): RawBook {
  return { ...held.book, sheets: held.book.sheets.map((s) => (s.name === ref.sheet ? { ...s, cells: [...s.cells.filter((c) => c.row !== ref.row), ...row] } : s)) }
}

/** Whether a big book kept this row of a sheet. The last row it kept can be cut short. */
function isKept(held: Held, sheet: string, row: number) {
  const { cells, rowCount } = held.book.sheets.find((s) => s.name === sheet)!
  const last = cells.at(-1)?.row ?? 0
  return row > rowCount || row < last || last >= rowCount
}

/** A typed cell with an empty text shows nothing. */
const isFilled = (c: RawCell) => isResult(c) || c.value !== ''
const kindOf = (c: RawCell): Kind => (isResult(c) ? 'result' : typeof c.value === 'string' ? 'text' : 'typed')

function stateOf(held: Held, sheet: string, c: RawCell): Trust | undefined {
  if (!isResult(c)) return undefined
  return held.trust.get(key({ sheet, row: c.row, col: c.col })) ?? (c.value === undefined ? 'nostored' : 'unchecked')
}

/** What a cell shows, as the grid and the lists have it. */
function content(held: Held, sheet: string, c: RawCell) {
  const trust = stateOf(held, sheet, c)
  return {
    ...(c.value === undefined ? { value: 'no result stored' } : shown(held.book, c.value, c.numFmt)),
    kind: kindOf(c),
    ...(typeof c.value === 'number' && { number: true as const }),
    ...(trust && { trust }),
    ...held.changed.get(key({ sheet, row: c.row, col: c.col })),
  }
}

/** What one cell named in a formula shows. `cell` is undefined for an empty one, and `known` false where a big book did not read its row. */
function usedCell(held: Held, at: CellRef, cell: RawCell | undefined, known: boolean, value: Value | undefined, numFmt: string | undefined, noResult?: true): Pick<Used, 'value' | 'rough' | 'trust' | 'now' | 'unsure' | 'kind'> {
  const trust = cell && known ? stateOf(held, at.sheet, cell) : undefined
  const kind = !known ? ('unread' as const) : cell && isFilled(cell) ? kindOf(cell) : ('empty' as const)
  const state = { kind, ...(trust && { trust }), ...held.changed.get(key(at)) }
  if (!known) return { ...state, value: UNREAD }
  if (noResult) return { ...state, value: 'no result stored' }
  if (value === null || value === undefined || value === '') return { ...state, value: 'empty' }
  return { ...state, ...shown(held.book, value, numFmt) }
}

/** `book` is the whole one, or for a big book what is known around the formula. `own` is the formula's row. */
function explained(held: Held, book: RawBook, ref: CellRef, cell: RawCell | undefined, own: RawCell[]): { sentence: string | null; parts: Used[] } {
  let corrections = held.corrections
  const unread = new Set<string>()
  const read = (sheet: string, row: number) => !held.book.big || (sheet === ref.sheet && row === ref.row) || isKept(held, sheet, row)
  // A cell that was not read is called by its address, never by a name guessed from what was.
  if (held.book.big && cell?.formula)
    for (const a of listRefs(cell.formula, ref.sheet, book, ref))
      for (const [row, col] of [[a.r1, a.c1], [a.r2, a.c2]] as const) {
        if (read(a.sheet, row)) continue
        const id = key({ sheet: a.sheet, row, col })
        unread.add(id)
        corrections = { [id]: columnLetters(col) + row, ...corrections }
      }
  const { sentence, parts } = explain(book, ref, corrections)
  return {
    sentence,
    parts: parts.map(({ label, ref: address, area, value, numFmt, noResult }) => {
      const single = area.r1 === area.r2 && area.c1 === area.c2
      // In a big book the index has the kept rows only, and the formula's own row is not always one of them.
      const row = area.sheet === ref.sheet && area.r1 === ref.row ? own : indexOf(held, area.sheet).rows.get(area.r1)
      const used = single ? row?.find((c) => c.col === area.c1) : undefined
      // A block of cells has no value of its own.
      if (!single) return { label, address, area, value: '' }
      return { label, address, area, ...usedCell(held, { sheet: area.sheet, row: area.r1, col: area.c1 }, used, read(area.sheet, area.r1), value, numFmt, noResult) }
    }),
  }
}

/** The value is the one Excel stored, never our own. */
function mainResult(held: Held, ref: CellRef): MainResult {
  const row = indexOf(held, ref.sheet).rows.get(ref.row)!
  const cell = row.find((c) => c.col === ref.col)!
  const label = labelFor(held.book, ref, held.corrections)
  return {
    ref,
    name: label.source === 'none' ? `${sheetTitle(ref.sheet)} ${label.text}` : label.text,
    found: label.source !== 'none' && label.source !== 'corrected',
    ...(cell.value === undefined ? { value: null } : shown(held.book, cell.value, cell.numFmt)),
    ...held.changed.get(key(ref)),
    trust: held.trust.get(key(ref))!,
  }
}

const main = (held: Held) => held.results?.map((ref) => mainResult(held, ref)) ?? null
const things = (held: Held): Overview['things'] =>
  findThings(held.book, held.trust, held.corrections, held.graph).map((thing) => {
    const { refs, sheet, ...check } = thing
    // A check is about sheets, or else about its cells.
    if (sheet !== undefined) return { ...check, refs: [], sheets: refs.length ? refs.map((r) => r.sheet) : [sheet] }
    return { ...check, refs: refs.map((ref) => ({ ...ref, name: labelFor(held.book, ref, held.corrections).text, ...wordsOfOne(held.book, thing, ref, held.graph, held.unseen) })) }
  })

/** The lines of a breakdown, each with what its cell shows now. `book` is what `explained` gets. */
function steps(held: Held, book: RawBook, ref: CellRef): Breakdown | undefined {
  // In a big book, only the first rows of each sheet and the formula's own are sure to be there.
  const read = (a: Area) => !held.book.big || (a.sheet === ref.sheet && a.r1 === ref.row && a.r2 === ref.row) || isKept(held, a.sheet, Math.min(a.r2, held.book.sheets.find((s) => s.name === a.sheet)!.rowCount))
  const found = breakdown(book, ref, held.corrections, read, held.values)
  if (!found) return undefined
  const line = (term: Term): Line => {
    if ('number' in term) return { sign: term.sign, number: String(term.number) }
    const { sign, ref: at, label, numFmt, share, was } = term
    const { sheet, row, col } = at
    const area = { sheet, r1: row, c1: col, r2: row, c2: col }
    const cellAt = (r: CellRef) => rowsOf(book, r.sheet)!.get(r.row)?.find((c) => c.col === r.col)
    const cell = cellAt(at)
    const source = sourceOf(book, at, (copy) => held.trust.get(key(copy)) === 'matched')
    const first = source && cellAt({ sheet: source.area.sheet, row: source.area.r1, col: source.area.c1 })
    const address = (sheet === ref.sheet ? '' : sheetPrefix(sheet)) + areaAddress(area)
    return { sign, label, address, area, ...usedCell(held, at, cell, true, cell?.value, numFmt), ...(share !== undefined && { share }), ...(was !== undefined && { was }), ...(source && { source: { ...source, ...(first && { kind: kindOf(first) }) } }) }
  }
  return { ...found, lines: found.lines.map(line) }
}

/** A typed number that can be tried, or why it cannot. A date or a time is not tried. */
function tryable(held: Held, ref: CellRef, cell: RawCell | undefined): Pick<Explained, 'tryable' | 'untried'> {
  if (!cell || isResult(cell) || typeof cell.value !== 'number' || ['date', 'time'].includes(formatKind(cell.numFmt))) return {}
  const { untried } = held
  return untried ? { untried } : { tryable: { value: cell.value, ...(isPercentFormat(cell.numFmt) && { percent: true as const }) } }
}

/** Whether something other than a formula may use a cell. */
function otherUse(held: Held, { sheet, row, col }: CellRef): Explained['mayUse'] {
  // A chart that was not found can read any sheet.
  if (held.unseen || held.book.missedLinks?.length) return 'unseen'
  held.others ??= otherAreas(held.book)
  return held.others.some((a) => a.sheet === sheet && row >= a.r1 && row <= a.r2 && col >= a.c1 && col <= a.c2) ? 'other' : undefined
}

// Asks

const blockOf = (row: number) => Math.floor((row - 1) / BLOCK)

async function rows(held: Held, sheet: string, from: number, to: number): Promise<GridCell[]> {
  to = Math.min(to, from + BLOCK - 1)
  const wanted = Array.from({ length: blockOf(to) - blockOf(from) + 1 }, (_, i) => blockOf(from) + i)
  const reading = held.book.big ? wanted.map((k) => block(held, sheet, k)) : [Promise.resolve(indexOf(held, sheet).rows)]
  if (held.book.big) waitFor(held, 'grid', wanted.map((k) => blockId(sheet, k)))
  const read = await Promise.all(reading)
  const found: GridCell[] = []
  for (let row = from; row <= to; row++)
    for (const cell of read[held.book.big ? blockOf(row) - wanted[0]! : 0]!.get(row) ?? []) {
      if (!isFilled(cell)) continue
      const { value: text, ...rest } = content(held, sheet, cell)
      found.push({ row, col: cell.col, text, ...rest })
    }
  return found
}

/** What fills a cell without a formula of its own. */
function filledBy(held: Held, sheet: string, arrayRef: string): Explained['filled'] {
  const area = parseArea(sheet, arrayRef)!
  if (held.book.sheets.find((s) => s.name === sheet)!.dataTables.includes(arrayRef)) return { table: true, address: areaAddress(area), area }
  const { r1, c1 } = area
  return { table: false, address: columnLetters(c1) + r1, area: { sheet, r1, c1, r2: r1, c2: c1 } }
}

async function explainCell(held: Held, ref: CellRef, map?: true): Promise<Explained> {
  const all = held.book.big ? await askedBlock(held, ref.sheet, blockOf(ref.row), map) : indexOf(held, ref.sheet).rows
  const row = all.get(ref.row) ?? []
  const cell = row.find((c) => c.col === ref.col && isFilled(c))
  const book = held.book.big ? around(held, ref, row) : held.book
  const label = labelFor(book, ref, held.corrections)
  const made = steps(held, book, ref)
  const mayUse = cell && otherUse(held, ref)
  return {
    ...(made && { steps: made }),
    ...tryable(held, ref, cell),
    ...(mayUse && { mayUse }),
    name: label.text,
    from: label.source === 'corrected' ? 'yours' : label.source === 'none' ? 'none' : 'nearby',
    ...(cell ? content(held, ref.sheet, cell) : { value: '', kind: 'empty' as const }),
    ...(cell?.formula !== undefined && { formula: shownFormula(cell.formula, held.book.externalLinks) }),
    ...(cell?.formula === undefined && cell?.arrayRef !== undefined && { filled: filledBy(held, ref.sheet, cell.arrayRef) }),
    ...explained(held, book, ref, cell, row),
  }
}

async function list(held: Held, sheet: string, area: Area, map?: true): Promise<Listed> {
  const { r1, c1, r2, c2 } = area
  let all: Rows
  let order: number[]
  let partly = false
  if (held.book.big) {
    const end = (blockOf(r1) + 1) * BLOCK
    partly = Math.min(r2, held.book.sheets.find((s) => s.name === sheet)!.rowCount) > end
    all = await askedBlock(held, sheet, blockOf(r1), map)
    order = [...all.keys()].sort((a, b) => a - b)
  } else ({ rows: all, order } = indexOf(held, sheet))
  const found: Listed = { address: areaAddress(area), cells: [], total: 0, ...(partly && { partly }) }
  for (const row of order) {
    if (row < r1 || row > r2) continue
    for (const cell of all.get(row)!) {
      if (cell.col < c1 || cell.col > c2 || !isFilled(cell)) continue
      found.total++
      if (found.cells.length === LISTED) continue
      const ref = { sheet, row, col: cell.col }
      const { number: _, ...shows } = content(held, sheet, cell)
      found.cells.push({
        label: labelFor(held.book.big ? around(held, ref, all.get(row)!) : held.book, ref, held.corrections).text,
        address: columnLetters(cell.col) + row,
        area: { sheet, r1: row, c1: cell.col, r2: row, c2: cell.col },
        ...shows,
      })
    }
  }
  return found
}

/** Whether a filled cell is one of those asked for. */
function isAsked(held: Held, show: Show, sheet: string, cell: RawCell) {
  const id = key({ sheet, row: cell.row, col: cell.col })
  const isError = (value: Value | undefined) => typeof value === 'object' && value !== null
  if (show === 'typed' || show === 'result') return kindOf(cell) === show
  if (show === 'error') return held.changed.has(id) ? isError(held.values.get(id)) : isError(cell.value)
  if (show === 'changed') return held.changed.has(id)
  return held.watch.some((r) => key(r) === id)
}

function next(held: Held, { sheet, show, from, back }: Extract<Ask, { type: 'next' }>): Next {
  const { rows, order } = indexOf(held, sheet)
  let total = 0
  let first: Next | undefined
  let last: Next | undefined
  let found: Next | undefined
  for (const row of order)
    for (const cell of rows.get(row)!) {
      if (!isFilled(cell) || !isAsked(held, show, sheet, cell)) continue
      last = { total: 0, row, col: cell.col, nth: ++total }
      first ??= last
      const side = row - from.row || cell.col - from.col
      if (back ? side < 0 : side > 0 && !found) found = last
    }
  return { ...(found ?? (back ? last : first)), total, ...(held.book.big && { partly: true as const }) }
}

async function search(held: Held, text: string, only: Only = {}): Promise<Found> {
  const own = ++held.finds
  const { changed, values } = held
  const now = (id: string) => {
    const text = changed.get(id)?.now
    return text === undefined ? undefined : { text, value: values.get(id) }
  }
  const { sheets, cells, more, partly } = await find(held.book, text, { main: held.results ?? [], corrections: held.corrections, newer: () => own !== held.finds, sheet: only.sheet, allow: only.show && ((sheet, cell) => isAsked(held, only.show!, sheet, cell)), ...(changed.size && { now }) })
  return {
    sheets,
    cells: cells.map(({ sheet, cell }) => {
      const { number: _, ...shows } = content(held, sheet, cell)
      const area = { sheet, r1: cell.row, c1: cell.col, r2: cell.row, c2: cell.col }
      return { sheet, label: labelFor(held.book, { sheet, row: cell.row, col: cell.col }, held.corrections).text, address: areaAddress(area), area, ...shows }
    }),
    more,
    ...(partly && { partly }),
  }
}

/** What one cell shows, for a list of cells from several sheets. */
function target(held: Held, { sheet, row, col }: CellRef): Target {
  const cell = indexOf(held, sheet).rows.get(row)!.find((c) => c.col === col)!
  const { number: _, kind: __, ...shows } = content(held, sheet, cell)
  const area = { sheet, r1: row, c1: col, r2: row, c2: col }
  return { sheet, label: labelFor(held.book, { sheet, row, col }, held.corrections).text, address: areaAddress(area), area, ...shows }
}

const isThere = (held: Held, { sheet, row, col }: CellRef) => held.book.sheets.some((s) => s.name === sheet) && !!indexOf(held, sheet).rows.get(row)?.some((c) => c.col === col && isFilled(c))

/**
 * What `of` changes: the numbers that are watched, or else the results nearest to it, which are those that nothing
 * reads, or else any, on the nearest sheet in the order of the workbook first.
 */
function targets(held: Held, of: CellRef, reached: CellRef[]): { targets: Target[]; nearest?: true } {
  const graph = held.graph!
  const ids = new Set(reached.map(key))
  const watched = held.watch.filter((r) => ids.has(key(r)))
  if (watched.length || !reached.length) return { targets: watched.map((r) => target(held, r)) }
  const sheets = new Map(held.book.sheets.map((s, i) => [s.name, i]))
  const home = sheets.get(of.sheet) ?? 0
  const at = (r: CellRef) => sheets.get(r.sheet)!
  const results = reached.filter((r) => graph.isResult(r))
  const ends = results.filter((r) => !graph.isRead(r))
  // In a circle, every one is read.
  const found = (ends.length ? ends : results).sort((a, b) => Math.abs(at(a) - home) - Math.abs(at(b) - home) || at(a) - at(b) || a.row - b.row || a.col - b.col)
  return { targets: found.slice(0, NEAREST).map((r) => target(held, r)), ...(found.length > 0 && { nearest: true as const }) }
}

const hasMoved = (held: Held, id: string) => held.changed.has(id) && !held.changed.get(id)!.unsure

/** Cells told as few lines, in the order of the workbook. */
function groupsOf(held: Held, cells: CellRef[], onwards = false): Groups {
  const sheets = new Map(held.book.sheets.map((s, i) => [s.name, i]))
  const cellAt = ({ sheet, row, col }: CellRef) => indexOf(held, sheet).rows.get(row)?.find((c) => c.col === col)
  const there = cells.filter(cellAt).sort((a, b) => sheets.get(a.sheet)! - sheets.get(b.sheet)!)
  const areas = grouped(there, (r) => {
    const { formula, arrayRef } = cellAt(r)!
    return formula === undefined ? `filled ${arrayRef}` : toPattern(formula, r.row, r.col)
  })
  const groups = areas.slice(0, LISTED).map((area): Group => {
    const { sheet, r1, c1, r2, c2 } = area
    const count = (r2 - r1 + 1) * (c2 - c1 + 1)
    const all = function* () {
      for (let row = r1; row <= r2; row++) for (let col = c1; col <= c2; col++) yield { sheet, row, col }
    }
    const used = onwards && [...all()].some((r) => held.graph!.isRead(r)) && { used: true as const }
    if (count === 1) return { ...target(held, { sheet, row: r1, col: c1 }), count, moved: hasMoved(held, key({ sheet, row: r1, col: c1 })) ? 1 : 0, ...used }
    let moved = 0
    for (const r of all()) if (hasMoved(held, key(r))) moved++
    return { sheet, label: areaName(held.book, area, sheet, held.corrections), address: areaAddress(area), area, value: '', count, moved, ...used }
  })
  return { cells: there.length, groups }
}

/** Null for a big book, which does not keep all its formulas. */
function moves(held: Held, ref: CellRef, near?: true): Moves | null {
  const { graph } = held
  if (!graph) return null
  if (near) return { next: groupsOf(held, graph.readers(ref), true), all: { cells: 0, groups: [] }, ends: [] }
  const reached = graph.downstream([ref], true)
  return { next: groupsOf(held, graph.readers(ref)), all: groupsOf(held, reached), ends: targets(held, ref, reached).targets }
}

/** Typed numbers that move a main result or, where none was found, any other number. Those that most formulas name by themselves come first. */
function inputs(held: Held): Input[] {
  const { graph, book } = held
  if (!graph || held.untried) return []
  // Which ones they are does not change with what is tried or named.
  held.inputs ??= findInputs(held, graph, book)
  return held.inputs.map(({ ref, ...rest }) => ({ ...target(held, ref), ...rest }))
}
function findInputs(held: Held, graph: Graph, book: RawBook): NonNullable<Held['inputs']> {
  const typed = book.sheets
    .flatMap(({ name: sheet, cells }) =>
      cells.flatMap((cell) => {
        const ref = { sheet, row: cell.row, col: cell.col }
        return 'tryable' in tryable(held, ref, cell) && graph.isRead(ref) ? [{ ref, times: graph.timesNamed(ref) }] : []
      }),
    )
    .sort((a, b) => b.times - a.times)
  const main = new Set((held.results ?? []).map(key))
  const found: NonNullable<Held['inputs']> = []
  const others: typeof found = []
  const until = performance.now() + LOOKING
  // Each look goes through all that the number moves.
  for (const { ref } of typed) {
    if (found.length === INPUTS || performance.now() > until) break
    const reached = graph.downstream([ref], true)
    if (reached.some((r) => main.has(key(r)))) found.push({ ref, moves: reached.length, toResult: true })
    else if (reached.length && others.length < INPUTS) others.push({ ref, moves: reached.length })
  }
  return found.length ? found : others
}

const isTypedNumber = (held: Held, { ref, value }: Edit) =>
  Number.isFinite(value) && held.book.sheets.some((s) => s.name === ref.sheet) && !!indexOf(held, ref.sheet).rows.get(ref.row)?.some((c) => c.col === ref.col && !isResult(c) && typeof c.value === 'number')

const isChanged = (error: unknown) => (error as Error).message === CHANGED
async function wholeFile(file: Blob, book: RawBook) {
  const { readAgain } = await import('./package/read')
  return readAgain(file, book, async () => new Uint8Array(await file.arrayBuffer()))
}

/** Ends the engine for trying, and with it all that was tried. */
function drop(held: Held) {
  // One that never opened has nothing to close.
  held.trial?.then((trial) => trial.close()).catch(() => {})
  held.trial = undefined
  held.changed = new Map()
  held.edits = []
  held.values = new Map()
}

/** `asked` is the file that was open when the try was asked for. */
async function tryNumbers(asked: Held, { edits, of, watch }: Extract<Ask, { type: 'try' }>): Promise<Tried> {
  if (asked.graph) asked.watch = watch ? watch.filter((r) => isThere(asked, r)) : (asked.results ?? [])
  if (edits.length && !(!asked.untried && edits.every((edit) => isTypedNumber(asked, edit)))) return { cannot: CANNOT, kept: true }
  // The same numbers as before change nothing. So putting everything back where nothing was tried needs no engine.
  if (JSON.stringify(edits) !== JSON.stringify(asked.edits)) {
    const opening = (asked.trial ??= import('./engine/tried').then(async ({ openTrial }) => openTrial(await wholeFile(asked.file, asked.book), asked.book)))
    try {
      const trial = await opening
      // Another file was opened while this try waited, and no engine is opened for the old one.
      if (asked !== held) return { cannot: CANNOT }
      // A try before this one failed and dropped this engine, so another is opened.
      if (asked.trial !== opening) return tryNumbers(asked, { type: 'try', edits, ...(of && { of }), ...(watch && { watch }) })
      asked.changed = trial.set(edits, asked.results ?? [])
      asked.edits = edits
      asked.values = trial.values()
    } catch (error) {
      if (asked.trial === opening) drop(asked)
      return { cannot: isChanged(error) ? CHANGED : CANNOT }
    }
  }
  const reached = of && asked.graph?.downstream([of])
  // What only a formula like INDIRECT may read is told as moving once it does.
  const linked = reached && new Set(asked.graph!.downstream([of], true).map(key))
  const sure = reached?.filter((r) => linked!.has(key(r)) || asked.changed.has(key(r)))
  const typed = new Set(edits.map((edit) => key(edit.ref)))
  const changed = reached ? reached.map(key).filter((id) => asked.changed.has(id)) : [...asked.changed.keys()].filter((id) => !typed.has(id))
  const moved = changed.filter((id) => hasMoved(asked, id)).length
  return { main: main(asked), watched: asked.watch.map((r) => target(asked, r)), ...(reached ? targets(asked, of, sure!.length ? sure! : reached) : { targets: [] }), moved, ...(changed.length > moved && { unsure: changed.length - moved }) }
}

function answer(held: Held, ask: Ask): Promise<unknown> | Renamed {
  if (ask.type === 'rows') return rows(held, ask.sheet, ask.from, ask.to)
  if (ask.type === 'cell') return explainCell(held, ask.ref, ask.map)
  if (ask.type === 'area') return list(held, ask.sheet, ask.area, ask.map)
  if (ask.type === 'try') return tryNumbers(held, ask)
  if (ask.type === 'moves') return Promise.resolve(moves(held, ask.ref, ask.near))
  if (ask.type === 'inputs') return Promise.resolve(inputs(held))
  if (ask.type === 'find') return search(held, ask.text, ask.only)
  if (ask.type === 'next') return Promise.resolve(next(held, ask))
  held.corrections = ask.corrections
  return { main: main(held), things: things(held) }
}

/** Whether some value of the sheet is shown other than as Excel does. A format treats the numbers of one span alike, so each span is tried once. */
function hasRough(book: RawBook, sheet: RawSheet) {
  const tried = new Set<string>()
  const single = new Map<string, boolean>()
  const signed = (numFmt: string) => single.get(numFmt) ?? single.set(numFmt, oneSection(numFmt)).get(numFmt)!
  const rough = (value: Value, numFmt: string) => !!shown(book, value, numFmt).rough
  return (
    sheet.cells.some(({ value, numFmt }) => {
      if (value === undefined || numFmt === undefined || numFmt === 'General' || numFmt === '@') return false
      let span: string = typeof value
      if (typeof value === 'number') {
        // Very large, and near zero from below in a format that keeps the minus sign itself, the number decides.
        if ((value < 0 && value > -1 && signed(numFmt)) || Math.abs(value) >= 1e12) return rough(value, numFmt)
        span = value < 0 ? 'negative' : value === 0 ? 'zero' : value < 1 ? 'part' : value < 2958466 ? 'date' : 'large'
      }
      const kind = `${span} ${numFmt}`
      if (tried.has(kind)) return false
      tried.add(kind)
      return rough(value, numFmt)
    }) ||
    // A big book keeps only the first rows. The ends of each column speak for the others.
    (book.big && sheet.columns.some(({ numFmt, min, max }) => numFmt !== undefined && [min, max].some((v) => v !== undefined && rough(v, numFmt))))
  )
}

function lists(book: RawBook): Overview['lists'] {
  return profileLists(book).map((list) => ({
    ...list,
    columns: list.columns.map(({ name, blanks, counts, holds }) => {
      const column = { name, ...(blanks !== undefined && { blanks }) }
      if (counts) return { ...column, holds: counts.map(([value, times]) => `${value} ${times.toLocaleString('en')}`).join(', ') }
      if (!holds) return { ...column, holds: 'not counted' }
      if (holds.kind === 'numbers') {
        const [from, to] = [shown(book, holds.min, holds.minFmt), shown(book, holds.max, holds.maxFmt)]
        const kind = formatKind(holds.minFmt)
        return { ...column, holds: `${kind === 'date' ? 'Dates' : kind === 'time' ? 'Times' : 'Numbers'} from ${from.value} to ${to.value}`, ...((from.rough || to.rough) && { rough: true as const }) }
      }
      if (holds.kind === 'only') {
        const { value, rough } = shown(book, holds.value, holds.numFmt)
        // Beside empty cells, not all of them show it.
        return { ...column, holds: `${blanks === 0 ? 'All show' : 'Only'} ${value}`, ...(rough && { rough }) }
      }
      if (holds.kind === 'different') return { ...column, holds: `${holds.count.toLocaleString('en')} different values` }
      return { ...column, holds: { 'all-different': 'All different', 'different-kinds': 'Different kinds of numbers', 'same-number': 'The same number, shown in different ways', 'not-shown': 'Numbers that the cells do not show', unknown: 'Not known', nothing: 'Nothing', other: 'Mixed values' }[holds.kind] }
    }),
  }))
}

/** The stored results, when the engine could not load or gave up. */
const storedTrust = (book: RawBook) =>
  new Map<string, Trust>(book.sheets.flatMap((s) => s.cells.filter(isResult).map((c) => [key({ sheet: s.name, row: c.row, col: c.col }), c.value === undefined ? 'nostored' : 'unchecked'] as const)))

let held: Held | undefined

async function open({ id, file, calculate }: Extract<WorkerRequest, { file: Blob }>): Promise<Opened> {
  const post = (progress: Progress) => self.postMessage({ id, progress } satisfies WorkerResponse)
  post({ stage: 'reading' })
  // Imported on demand: the engine uses top-level await, and a message sent
  // before a module worker has set its handler can be lost.
  const { readBook } = await import('./package/read')
  let percent = 0
  const read = await readBook(file, {
    onProgress(share) {
      // One message for each percent is enough, however many pieces the file is read in.
      const now = Math.floor(share * 100)
      if (now > percent) post({ stage: 'reading', share: (percent = now) / 100 })
    },
  })
  if (!read.ok) return { refusal: read.refusal }
  const { book } = read

  let trust = new Map<string, Trust>()
  let results: CellRef[] | null = null
  let level: Level = 'big'
  let reason: string | undefined
  // A big book keeps too few cells to say this.
  let noneStored = false
  let graph: Graph | undefined
  let untried: Untried | undefined = 'big'
  if (!book.big) {
    post({ stage: 'fetching' })
    let fetched = false
    try {
      const { openEngine } = await import('./engine/engine')
      const { assignTrust } = await import('./engine/trust')
      fetched = true
      // The page gives this only so long, and the time to fetch the engine must not count.
      post({ stage: 'calculating' })
      const bytes = await wholeFile(file, book)
      const started = performance.now()
      const engine = await openEngine(bytes, book, { calculate, save: false })
      try {
        trust = assignTrust(book, engine)
        const slow = performance.now() - started > SLOW
        untried = !engine.calculated ? 'failed' : slow ? 'slow' : !trust.size ? 'unused' : book.asShown ? 'rounded' : [...trust.values()].includes('matched') ? undefined : 'unconfirmed'
        graph = engine.graph
        level = engine.level
        // Only why nothing was calculated. The page has its own words for macros.
        if (!engine.calculated) reason = engine.lookOnlyReason
      } finally {
        engine.close()
      }
    } catch (error) {
      if (isChanged(error)) throw error
      // A file that was read is shown, whatever the engine does.
      trust = storedTrust(book)
      graph = buildGraph(book)
      level = 'look-only'
      reason = fetched ? FAILED_REASON : MISSING_REASON
      untried = fetched ? 'failed' : 'missing'
    }
    results = suggestResults(book, graph)
    noneStored = trust.size > 0 && [...trust.values()].every((state) => state === 'nostored')
    // The reasons speak of stored results, and there are none.
    if (noneStored) reason = undefined
  }

  if (held) drop(held)
  const unseen = looksUpCells(book, graph)
  const named = namedSheets(book)
  held = { file, book, trust, results, corrections: {}, index: new Map(), blocks: new Map(), graph, unseen, ...(untried && { untried }), changed: new Map(), edits: [], values: new Map(), finds: 0, watch: results ?? [] }
  const counts: Partial<Record<Trust, number>> = {}
  for (const state of trust.values()) counts[state] = (counts[state] ?? 0) + 1
  const map = buildMap(book)
  const tour = buildTour(book)
  const kinds = new Map(tour.map((t) => [t.sheet, t.kind]))
  const formulas = map.sheets.reduce((n, s) => n + s.formulas, 0)
  return {
    overview: {
      fingerprint: book.fingerprint,
      tour: tour.map((t) => t.sheet),
      level,
      ...(reason !== undefined && { reason }),
      cells: book.cellCount,
      typed: map.sheets.reduce((n, s) => n + s.typed, 0),
      formulas,
      results: counts,
      noneStored,
      unseen,
      macros: book.hasMacros,
      sheets: map.sheets.map((s, i) => ({ ...s, kind: kinds.get(s.name)!, rows: book.sheets[i]!.rowCount, cols: book.sheets[i]!.colCount, rough: hasRough(book, book.sheets[i]!), named: named.has(s.name) })),
      first: tour[0]?.sheet,
      links: map.links,
      lists: lists(book),
      things: things(held),
      main: main(held),
      ...(untried && { untried }),
    },
  }
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  let response: WorkerResponse
  try {
    response = 'file' in data ? { id: data.id, opened: await open(data) } : { id: data.id, answer: await answer(held!, data.ask) }
  } catch (error) {
    response = (error as Error).name === 'AbortError' ? { id: data.id, aborted: true } : { id: data.id, error: error instanceof Error ? error.message : String(error) }
  }
  self.postMessage(response)
}
