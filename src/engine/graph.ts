// Which results depend on which cells, worked out from the formulas alone.
import { type Area, listFunctions, listRefs, parseArea } from '../package/refs'
import type { CellRef, RawBook, RawCell } from '../types'

/** Everything a cell of `result` shows depends on the areas it was registered with. */
type Reader = { sheet: string; result: Area }
type Range = { area: Area; readers: Reader[] }
type SheetIndex = { single: Map<number, Reader[]>; byColumn: Map<number, Range[]>; wide: Range[]; results: Set<number>; rows: number; cols: number }

export type Graph = {
  /**
   * Every result that these cells may reach, through any number of steps, without the cells themselves. Formulas that
   * can read more than their references show, such as INDIRECT, OFFSET and DSUM, are always in it,
   * unless only what is `linked` by references is asked for.
   */
  downstream(from: CellRef[], linked?: true): CellRef[]
  /** Results of formulas that use random numbers or the current date. */
  random: CellRef[]
  /** The functions called by the formula behind this result. */
  functions(r: CellRef): Set<string> | undefined
  isResult(r: CellRef): boolean
  /** Whether a formula or what-if table reads this cell directly. */
  isRead(r: CellRef): boolean
  /** The formulas and tables that name this cell by itself, by the first cell each fills. Undefined when one reads it within a block. */
  namedBy(r: CellRef): CellRef[] | undefined
  /** The results of the formulas and tables that read this cell directly, by itself or within a block. */
  readers(r: CellRef): CellRef[]
  /** How many formulas and tables name this cell by itself. */
  timesNamed(r: CellRef): number
  /**
   * Whether this result depends on itself through the references of formulas. What a formula finds only while it works
   * is not seen. The first ask finds the circles of the whole book.
   */
  circular(r: CellRef): boolean
}

const RANDOM = ['RAND', 'RANDBETWEEN', 'RANDARRAY', 'NOW', 'TODAY']
/** Ranges over more columns than this are kept in one list instead of one per column. */
const WIDE = 64
const id = (row: number, col: number) => row * 16384 + col - 1
export const isResult = (cell: RawCell) => cell.formula !== undefined || cell.arrayRef !== undefined

/**
 * Finds the ranges that cover a row without looking at all of them: running totals make one range per row.
 * Ranges are sorted by first row; `last` is a tree with the highest last row under each branch.
 */
function rowIndex(list: Range[]) {
  const ranges = [...list].sort((a, b) => a.area.r1 - b.area.r1)
  let size = 1
  while (size < ranges.length) size *= 2
  const start = new Int32Array(2 * size)
  ranges.forEach(({ area }, i) => { start[size + i] = area.r2 })
  for (let i = size - 1; i > 0; i--) start[i] = Math.max(start[2 * i]!, start[2 * i + 1]!)
  /** One walk through the ranges. It hands out each range once, and only when `take` accepts it. */
  return () => {
    const last = start.slice()
    return function find(row: number, take: (range: Range) => boolean, node = 1, from = 0, width = size) {
      if (last[node]! < row || from >= ranges.length || ranges[from]!.area.r1 > row) return
      if (width === 1) {
        if (take(ranges[from]!)) last[node] = 0
        return
      }
      find(row, take, 2 * node, from, width / 2)
      find(row, take, 2 * node + 1, from + width / 2, width / 2)
      last[node] = Math.max(last[2 * node]!, last[2 * node + 1]!)
    }
  }
}

/** Whether any of these areas holds the row. Sorted by first row, with the highest last row so far. */
function rowCover(areas: Area[]) {
  const sorted = [...areas].sort((a, b) => a.r1 - b.r1)
  const last: number[] = []
  for (const { r2 } of sorted) last.push(Math.max(r2, last.at(-1) ?? 0))
  return (row: number) => {
    let low = 0
    let high = sorted.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (sorted[middle]!.r1 <= row) low = middle + 1
      else high = middle
    }
    return low > 0 && last[low - 1]! >= row
  }
}

/** The groups of nodes that all reach each other (Tarjan's method, with its own stack as a chain can be very long). */
function groups(next: number[][]) {
  const found = new Int32Array(next.length).fill(-1)
  const low = new Int32Array(next.length)
  const done = new Uint8Array(next.length)
  const open: number[] = []
  const all: number[][] = []
  let count = 0
  for (let root = 0; root < next.length; root++) {
    if (found[root]! >= 0) continue
    const path = [root]
    const at = [0]
    while (path.length) {
      const v = path.at(-1)!
      const step = at[at.length - 1]!++
      if (!step) {
        found[v] = low[v] = count++
        open.push(v)
      }
      const w = next[v]![step]
      if (w !== undefined) {
        if (found[w]! < 0) {
          path.push(w)
          at.push(0)
        } else if (!done[w]) low[v] = Math.min(low[v]!, found[w]!)
        continue
      }
      path.pop()
      at.pop()
      const parent = path.at(-1)
      if (parent !== undefined) low[parent] = Math.min(low[parent]!, low[v]!)
      if (low[v] !== found[v]) continue
      const members: number[] = []
      let member: number
      do {
        member = open.pop()!
        done[member] = 1
        members.push(member)
      } while (member !== v)
      all.push(members)
    }
  }
  return all
}

/**
 * The results that depend on themselves, by sheet. A block is not spelled out cell by cell, as running totals would then
 * grow with the square of their number: each column of results has a tree, and a block reads the few branches that cover it.
 */
function findCircles(index: Map<string, SheetIndex>) {
  /** What each node reads. */
  const next: number[][] = []
  const node = (reads: number[] = []) => next.push(reads) - 1
  const sheets = new Map(
    [...index].map(([name, sheet]) => {
      const cells = new Map([...sheet.results].map((at) => [at, node()]))
      const columns = new Map<number, number[]>()
      for (const at of sheet.results) {
        const col = (at % 16384) + 1
        const rows = columns.get(col)
        if (rows) rows.push(Math.floor(at / 16384))
        else columns.set(col, [Math.floor(at / 16384)])
      }
      const trees = new Map(
        [...columns].map(([col, rows]) => {
          rows.sort((a, b) => a - b)
          const levels = [rows.map((row) => cells.get(id(row, col))!)]
          for (let level = levels[0]!; level.length > 1; levels.push(level)) {
            const below = level
            level = Array.from({ length: Math.ceil(below.length / 2) }, (_, i) => (2 * i + 1 < below.length ? node([below[2 * i]!, below[2 * i + 1]!]) : below[2 * i]!))
          }
          return [col, { rows, levels }] as const
        }),
      )
      return [name, { cells, trees }] as const
    }),
  )

  const formulas = new Map<Reader, number>()
  /** The node of a formula or table: each cell it fills reads it, and it reads what the formula names. */
  function formula(reader: Reader) {
    let found = formulas.get(reader)
    if (found !== undefined) return found
    formulas.set(reader, (found = node()))
    const { cells } = sheets.get(reader.sheet)!
    const { r1, c1, r2, c2 } = reader.result
    if (r1 === r2 && c1 === c2) {
      const cell = cells.get(id(r1, c1))
      if (cell !== undefined) next[cell]!.push(found)
    } else if ((r2 - r1 + 1) * (c2 - c1 + 1) < cells.size) {
      // Many small arrays must not each look at every result of the sheet.
      for (let row = r1; row <= r2; row++)
        for (let col = c1; col <= c2; col++) {
          const cell = cells.get(id(row, col))
          if (cell !== undefined) next[cell]!.push(found)
        }
    } else
      for (const [at, cell] of cells) {
        const [row, col] = [Math.floor(at / 16384), (at % 16384) + 1]
        if (row >= r1 && row <= r2 && col >= c1 && col <= c2) next[cell]!.push(found)
      }
    return found
  }

  for (const [name, sheet] of index) {
    const { cells, trees } = sheets.get(name)!
    for (const [at, readers] of sheet.single)
      for (const reader of readers) {
        const own = formula(reader)
        const cell = cells.get(at)
        if (cell !== undefined) next[own]!.push(cell)
      }
    const columns = [...trees.keys()].sort((a, b) => a - b)
    for (const range of new Set([...sheet.wide, ...[...sheet.byColumn.values()].flat()])) {
      const { r1, c1, r2, c2 } = range.area
      const block = node()
      for (let i = before(columns, c1); i < columns.length && columns[i]! <= c2; i++) {
        const { rows, levels } = trees.get(columns[i]!)!
        for (let low = before(rows, r1), high = before(rows, r2 + 1), level = 0; low < high; low >>= 1, high >>= 1, level++) {
          if (low & 1) next[block]!.push(levels[level]![low++]!)
          if (high & 1) next[block]!.push(levels[level]![--high]!)
        }
      }
      for (const reader of range.readers) next[formula(reader)]!.push(block)
    }
  }

  const circles = new Set(groups(next).flatMap((members) => (members.length > 1 ? members : [])))
  return new Map([...sheets].map(([name, { cells }]) => [name, new Set([...cells].flatMap(([at, cell]) => (circles.has(cell) ? [at] : [])))]))
}

/** How many numbers of a sorted list lie below `limit`. */
function before(list: number[], limit: number) {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (list[middle]! < limit) low = middle + 1
    else high = middle
  }
  return low
}

export function buildGraph(book: RawBook): Graph {
  const index = new Map<string, SheetIndex>(
    book.sheets.map((s) => [s.name, { single: new Map(), byColumn: new Map(), wide: [], results: new Set(s.cells.filter(isResult).map((c) => id(c.row, c.col))), rows: s.rowCount, cols: s.colCount }]),
  )
  const ranges = new Map<string, Range>()
  const moving: CellRef[] = []
  const random: CellRef[] = []
  const functions = new Map<string, Set<string>>()
  /** Thousands of formulas call the same functions, so they share one set. */
  const sets = new Map<string, Set<string>>()

  function register(areas: Area[], reader: Reader) {
    for (const area of areas) {
      const sheet = index.get(area.sheet)!
      if (area.r1 === area.r2 && area.c1 === area.c2) {
        const at = id(area.r1, area.c1)
        const readers = sheet.single.get(at)
        if (readers) readers.push(reader)
        else sheet.single.set(at, [reader])
        continue
      }
      const name = JSON.stringify([area.sheet, area.r1, area.c1, area.r2, area.c2])
      let range = ranges.get(name)
      if (!range) {
        ranges.set(name, (range = { area, readers: [] }))
        if (area.c2 - area.c1 >= WIDE) sheet.wide.push(range)
        else
          for (let c = area.c1; c <= area.c2; c++) {
            const list = sheet.byColumn.get(c)
            if (list) list.push(range)
            else sheet.byColumn.set(c, [range])
          }
      }
      range.readers.push(reader)
    }
  }

  /** The cells a formula fills. An array may claim whole columns, but only the used part of the sheet matters. */
  function cellsOf({ sheet, result }: Reader): CellRef[] {
    const { rows, cols } = index.get(sheet)!
    const cells: CellRef[] = []
    for (let row = result.r1; row <= Math.min(result.r2, Math.max(rows, result.r1)); row++)
      for (let col = result.c1; col <= Math.min(result.c2, Math.max(cols, result.c1)); col++) cells.push({ sheet, row, col })
    return cells
  }

  for (const sheet of book.sheets) {
    for (const { row, col, formula, arrayRef } of sheet.cells) {
      if (formula === undefined) continue
      const reader = { sheet: sheet.name, result: (arrayRef && parseArea(sheet.name, arrayRef)) || { sheet: sheet.name, r1: row, c1: col, r2: row, c2: col } }
      register(listRefs(formula, sheet.name, book, { row, col }), reader)
      const used = listFunctions(formula, sheet.name, book)
      if (!used.functions.size) continue
      const name = [...used.functions].join()
      const shared = sets.get(name) ?? used.functions
      sets.set(name, shared)
      const cells = cellsOf(reader)
      for (const cell of cells) functions.set(JSON.stringify([cell.sheet, cell.row, cell.col]), shared)
      if (used.moving) moving.push(...cells)
      if (RANDOM.some((f) => shared.has(f))) random.push(...cells)
    }
    // A what-if table is worked out from the formulas and inputs along its top and left edges.
    for (const ref of sheet.dataTables) {
      const result = parseArea(sheet.name, ref)
      if (result) register([{ ...result, r1: Math.max(1, result.r1 - 1), r2: Math.max(1, result.r1 - 1), c1: Math.max(1, result.c1 - 1) }, { ...result, c1: Math.max(1, result.c1 - 1), c2: Math.max(1, result.c1 - 1) }], { sheet: sheet.name, result })
    }
  }
  const indexes = new Map<Range[], ReturnType<typeof rowIndex>>()
  const covers = new Map<Range[], ReturnType<typeof rowCover>>()
  function covered(list: Range[], row: number) {
    let cover = covers.get(list)
    if (!cover) covers.set(list, (cover = rowCover(list.map((r) => r.area))))
    return cover(row)
  }
  /** Wide ranges over the same columns, by sheet. */
  const spans = new Map<SheetIndex, Range[][]>()
  function spansOf(sheet: SheetIndex) {
    let list = spans.get(sheet)
    if (list) return list
    const groups = new Map<string, Range[]>()
    for (const range of sheet.wide) {
      const name = `${range.area.c1}:${range.area.c2}`
      const group = groups.get(name)
      if (group) group.push(range)
      else groups.set(name, [range])
    }
    spans.set(sheet, (list = [...groups.values()]))
    return list
  }

  /** Whether a block that is read holds this cell. */
  function inBlock(sheet: SheetIndex, row: number, col: number) {
    const list = sheet.byColumn.get(col)
    if (list && covered(list, row)) return true
    return spansOf(sheet).some((span) => col >= span[0]!.area.c1 && col <= span[0]!.area.c2 && covered(span, row))
  }

  let circles: Map<string, Set<number>> | undefined
  return {
    circular: ({ sheet, row, col }) => !!(circles ??= findCircles(index)).get(sheet)?.has(id(row, col)),
    random,
    isRead({ sheet: name, row, col }) {
      const sheet = index.get(name)
      return !!sheet && (sheet.single.has(id(row, col)) || inBlock(sheet, row, col))
    },
    namedBy({ sheet: name, row, col }) {
      const sheet = index.get(name)
      if (!sheet) return []
      if (inBlock(sheet, row, col)) return undefined
      return (sheet.single.get(id(row, col)) ?? []).map(({ sheet, result }) => ({ sheet, row: result.r1, col: result.c1 }))
    },
    timesNamed: ({ sheet, row, col }) => index.get(sheet)?.single.get(id(row, col))?.length ?? 0,
    readers({ sheet: name, row, col }) {
      const sheet = index.get(name)
      if (!sheet) return []
      const blocks = [...(sheet.byColumn.get(col) ?? []), ...sheet.wide].filter(({ area: a }) => row >= a.r1 && row <= a.r2 && col >= a.c1 && col <= a.c2)
      const found = new Set([...(sheet.single.get(id(row, col)) ?? []), ...blocks.flatMap((block) => block.readers)])
      const cells = new Map([...found].flatMap(cellsOf).map((cell) => [JSON.stringify([cell.sheet, cell.row, cell.col]), cell]))
      return [...cells.values()]
    },
    functions: (r) => functions.get(JSON.stringify([r.sheet, r.row, r.col])),
    isResult: (r) => !!index.get(r.sheet)?.results.has(id(r.row, r.col)),
    downstream(from, linked) {
      if (!from.length) return []
      const seen = new Map(book.sheets.map((s) => [s.name, new Set<number>()]))
      const used = new Set<Range | Reader>()
      const walks = new Map<Range[], ReturnType<ReturnType<typeof rowIndex>>>()
      const found: CellRef[] = []
      const queue: CellRef[] = []
      const visit = (cell: CellRef) => {
        const cells = seen.get(cell.sheet)
        if (!cells || cells.has(id(cell.row, cell.col))) return false
        cells.add(id(cell.row, cell.col))
        queue.push(cell)
        return true
      }
      const reach = (readers: Reader[] | undefined) => {
        for (const reader of readers ?? []) {
          if (used.has(reader)) continue
          used.add(reader)
          for (const cell of cellsOf(reader)) if (visit(cell)) found.push(cell)
        }
      }
      for (const cell of from) visit(cell)
      if (!linked) for (const cell of moving) if (visit(cell)) found.push(cell)
      for (let cell = queue.pop(); cell; cell = queue.pop()) {
        const { row, col } = cell
        const sheet = index.get(cell.sheet)!
        reach(sheet.single.get(id(row, col)))
        for (const list of [sheet.byColumn.get(col), sheet.wide]) {
          if (!list?.length) continue
          let walk = walks.get(list)
          if (!walk) {
            const rows = indexes.get(list) ?? rowIndex(list)
            indexes.set(list, rows)
            walks.set(list, (walk = rows()))
          }
          walk(row, (range) => {
            if (col < range.area.c1 || col > range.area.c2) return false
            if (!used.has(range)) {
              used.add(range)
              reach(range.readers)
            }
            return true
          })
        }
      }
      return found
    },
  }
}
