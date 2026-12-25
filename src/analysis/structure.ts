// How the sheets feed each other, which results a person probably came for, and what the lists hold.
import { type Graph, isResult } from '../engine/graph'
import { columnLetters, listRefs, parseArea, toPattern } from '../package/refs'
import { type CellRef, type RawBook, type RawCell, type RawSheet, type Value } from '../types'
import { formatKind, hidesMinus, readsUp, shown } from './format'
import { cellOf, headingKind, isSingle, labelFor, type Node, treeOf } from './labels'

type Kind = 'result' | 'input' | 'working' | 'alone'
/** What a column holds when its texts are not counted. */
type Holds =
  | { kind: 'numbers'; min: number; max: number; minFmt?: string; maxFmt?: string }
  | { kind: 'only'; value: Value; numFmt?: string }
  | { kind: 'different'; count: number }
  | { kind: 'all-different' | 'different-kinds' | 'same-number' | 'not-shown' | 'unknown' | 'nothing' | 'other' }
/** `leftOut` is the only filled cell of a last line that was left out. It may be an unfinished entry. `table` marks an Excel table in a big book, whose number of rows is known. */
type List = { sheet: string; ref: string; rows: number; columns: { name: string; blanks?: number; counts?: [string, number][]; holds?: Holds }[]; leftOut?: string; table?: true }

/** A title or a list longer than these is something else. */
const MAX_TITLE = 120
const MAX_RESULTS = 6
const MAX_PATTERN = 12

/** A formula without a stored result may show something. */
const shows = (c: RawCell | undefined) => !!c && c.value !== '' && (c.value !== undefined || c.formula !== undefined)

/**
 * The column and kind of every sheet. Sheets that feed each other, however long the circle, are one group
 * (Tarjan's method, with its own stack because a workbook can have thousands of sheets in a row).
 */
function arrange(book: RawBook) {
  const at = new Map(book.sheets.map((s, i) => [s.name, i]))
  const reads = book.sheets.map((s) => s.sheetLinks.map((l) => at.get(l.to)!))
  const found = reads.map(() => -1)
  const low = reads.map(() => -1)
  const group = reads.map(() => -1)
  const open: number[] = []
  const columns: number[] = []
  let count = 0
  reads.forEach((_, root) => {
    if (found[root]! >= 0) return
    const path = [{ sheet: root, next: 0 }]
    while (path.length) {
      const step = path.at(-1)!
      const v = step.sheet
      if (!step.next && found[v]! < 0) {
        found[v] = low[v] = count++
        open.push(v)
      }
      const w = reads[v]![step.next++]
      if (w !== undefined) {
        if (found[w]! < 0) path.push({ sheet: w, next: 0 })
        else if (group[w]! < 0) low[v] = Math.min(low[v]!, found[w]!)
        continue
      }
      path.pop()
      const parent = path.at(-1)?.sheet
      if (parent !== undefined) low[parent] = Math.min(low[parent]!, low[v]!)
      if (low[v] !== found[v]) continue
      // A group is finished only after every group it reads.
      const members = open.splice(open.lastIndexOf(v))
      const id = columns.length
      for (const m of members) group[m] = id
      let column = 0
      for (const m of members) for (const r of reads[m]!) if (group[r] !== id) column = Math.max(column, columns[group[r]!]! + 1)
      columns.push(column)
    }
  })

  const readers = reads.map(() => 0)
  const readOutside = new Set<number>()
  reads.forEach((list, v) =>
    list.forEach((w, i) => {
      readers[w]! += book.sheets[v]!.sheetLinks[i]!.count
      if (group[w] !== group[v]) readOutside.add(group[w]!)
    }),
  )
  return book.sheets.map((s, i) => {
    const g = group[i]!
    const kind: Kind = !reads[i]!.length && !readers[i] ? 'alone' : !readOutside.has(g) ? 'result' : !reads[i]!.length ? 'input' : 'working'
    return { sheet: s.name, column: columns[g]!, readers: readers[i]!, kind }
  })
}

/** The only text of the first filled row, near the top. */
function titleOf({ cells }: RawSheet): string | null {
  let first: RawCell | undefined
  let filled = 0
  for (const cell of cells) {
    if (!shows(cell)) continue
    if (!first || cell.row < first.row) [first, filled] = [cell, 1]
    else if (cell.row === first.row) filled++
  }
  if (!first || filled !== 1 || first.row > 5 || typeof first.value !== 'string') return null
  const text = first.value.replace(/\s+/g, ' ').trim()
  return text.length <= MAX_TITLE && /\p{L}/u.test(text) ? text : null
}

function countsOf(book: RawBook, sheet: RawSheet) {
  let typed = 0
  let formulas = 0
  if (book.big)
    for (const column of sheet.columns) {
      typed += column.typed
      formulas += column.formulas.reduce((n, f) => n + f.count, 0)
    }
  else
    for (const cell of sheet.cells) {
      if (isResult(cell)) formulas++
      else if (typeof cell.value === 'number') typed++
    }
  return { typed, formulas }
}

/** `from` is the sheet that is read and `to` the one that reads it, so data flows from left to right. */
export function buildMap(book: RawBook) {
  const places = arrange(book)
  return {
    sheets: book.sheets.map((s, i) => ({ name: s.name, title: titleOf(s), column: places[i]!.column, hidden: s.hidden, ...countsOf(book, s) })),
    links: book.sheets.flatMap((s) => s.sheetLinks.map((l) => ({ from: l.to, to: s.name, count: l.count }))),
  }
}

/** Results first, then where the numbers come from, then what lies between. */
export function buildTour(book: RawBook): { sheet: string; kind: Kind }[] {
  const order: Kind[] = ['result', 'input', 'working', 'alone']
  const within = { result: (p: Place) => -p.column, input: (p: Place) => -p.readers, working: (p: Place) => p.column, alone: () => 0 }
  type Place = ReturnType<typeof arrange>[number]
  return arrange(book)
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || within[a.kind](a) - within[b.kind](b))
    .map(({ sheet, kind }) => ({ sheet, kind }))
}

/**
 * Whether a formula is a plain division, also when rounded or with something to show for an error. With `of`, one of or
 * by that cell.
 */
function divides(n: Node, of?: CellRef): boolean {
  const itself = (x: Node) => !!of && x.type === 'ref' && isSingle(x.area) && x.area.sheet === of.sheet && x.area.r1 === of.row && x.area.c1 === of.col
  const plain = (x: Node) => x.type === 'number' || x.type === 'text' || (x.type === 'ref' && isSingle(x.area))
  if (n.type === 'call' && (n.name === 'ROUND' || n.name === 'IFERROR') && n.args.length === 2) {
    const [first, other] = n.args as [Node, Node]
    const beside = other.type === 'minus' ? other.of : other
    return plain(beside) && !itself(beside) && divides(first, of)
  }
  return n.type === 'pair' && n.op === '/' && plain(n.a) && plain(n.b) && (!of || itself(n.a) || itself(n.b))
}

/** Whether the formula of `at` is a plain division, and with `ref` one of or by it. */
function dividedIn(book: RawBook, at: CellRef, ref?: CellRef) {
  const tree = treeOf(book, at, cellOf(book, at), true)
  return !!tree && divides(tree, ref)
}

/** Whether other formulas use a result only in a division, such as for a margin, a share or an average for each month. */
function onlyDivided(book: RawBook, graph: Graph, ref: CellRef) {
  const readers = graph.namedBy(ref)
  // In a circle of formulas none is the end of anything.
  return !!readers?.every((at) => dividedIn(book, at, ref)) && !graph.circular(ref)
}

/** The sheets that other sheets read, and only in divisions, such as a profit that a sheet of rates uses. */
function dividedSheets(book: RawBook) {
  const found = new Set(book.sheets.flatMap((s) => s.sheetLinks.map((l) => l.to)))
  for (const sheet of book.sheets)
    for (const { row, col, formula } of sheet.cells) {
      if (!sheet.sheetLinks.some((l) => l.to !== sheet.name && found.has(l.to))) break
      if (formula === undefined) continue
      const at = { sheet: sheet.name, row, col }
      for (const area of listRefs(formula, sheet.name, book, at))
        if (area.sheet !== sheet.name && found.has(area.sheet) && !(isSingle(area) && dividedIn(book, at, { sheet: area.sheet, row: area.r1, col: area.c1 }))) found.delete(area.sheet)
    }
  return found
}

export function suggestResults(book: RawBook, graph?: Graph): CellRef[] {
  if (!graph) return []
  const tour = buildTour(book).filter((t) => !book.sheets.find((s) => s.name === t.sheet)!.hidden)
  const divided = dividedSheets(book)
  const ends = tour.filter((t) => t.kind === 'result' || divided.has(t.sheet))
  const candidates = (ends.length ? ends : tour.filter((t) => t.kind === 'alone')).flatMap(({ sheet: name }) => {
    const sheet = book.sheets.find((s) => s.name === name)!
    /** Formulas copied this often down a column make up a list. */
    const listed = new Set(sheet.columns.flatMap((c) => c.formulas.filter((f) => f.count > MAX_PATTERN).map((f) => `${c.col} ${f.pattern}`)))
    // A date or a year is seldom what a person came for.
    return sheet.cells
      .filter((c) => isResult(c) && typeof c.value === 'number' && !headingKind(c))
      .sort((a, b) => a.row - b.row || a.col - b.col)
      .flatMap(({ row, col, formula, arrayRef }) => {
        if (formula !== undefined && listed.has(`${col} ${toPattern(formula, row, col)}`)) return []
        const array = arrayRef === undefined ? undefined : parseArea(name, arrayRef)
        return array && array.r2 - array.r1 >= MAX_PATTERN ? [] : [{ sheet: name, row, col }]
      })
  })
  const picked = new Set<CellRef>()
  const rows = new Set<string>()
  // First what no formula reads and is not itself a rate, then what is only divided, then the rates. One a row.
  const passes = [
    (ref: CellRef) => !graph.isRead(ref) && !dividedIn(book, ref),
    (ref: CellRef) => graph.isRead(ref) && onlyDivided(book, graph, ref),
    (ref: CellRef) => !graph.isRead(ref),
  ]
  for (const fits of passes)
    for (const ref of candidates) {
      if (picked.size === MAX_RESULTS) break
      const row = JSON.stringify([ref.sheet, ref.row])
      if (rows.has(row) || !fits(ref) || labelFor(book, ref, {}).source === 'none') continue
      rows.add(row)
      picked.add(ref)
    }
  return candidates.filter((ref) => picked.has(ref))
}

// Lists

type Rows = Map<number, Map<number, RawCell>>
type Column = { col: number; name: string }
/** `top` is the header's row, or the first data row without one. The list runs from `first` to `last` in these columns. */
type Block = { top: number; first: number; last: number; columns: Column[]; table?: true; leftOut?: string }

const cellKey = (row: number, col: number) => row * 16384 + col

/**
 * The cells of these columns that lie under a merged cell with something in it. They are not empty to a reader.
 * Each says whether its merged cell starts in a row above.
 */
function coveredBy(sheet: RawSheet, rows: Rows, columns: Column[]) {
  const covered = new Map<number, boolean>()
  for (const merge of sheet.merges) {
    const area = parseArea(sheet.name, merge)
    if (!area || !shows(rows.get(area.r1)?.get(area.c1))) continue
    for (const { col } of columns) {
      if (col < area.c1 || col > area.c2) continue
      for (let row = area.r1; row <= Math.min(area.r2, sheet.rowCount); row++) if (row !== area.r1 || col !== area.c1) covered.set(cellKey(row, col), row > area.r1)
    }
  }
  return covered
}

/** The columns of one header row, split where nothing stands between two headers in it or in the five rows under it. */
function runs(sheet: RawSheet, rows: Rows, top: number, columns: Column[]) {
  const merged = sheet.merges.flatMap((m) => parseArea(sheet.name, m) ?? []).filter((a) => a.r1 <= top + 5 && a.r2 >= top && shows(rows.get(a.r1)?.get(a.c1)))
  const empty = (col: number) => [0, 1, 2, 3, 4, 5].every((i) => !shows(rows.get(top + i)?.get(col))) && !merged.some((a) => col >= a.c1 && col <= a.c2)
  const found: Column[][] = []
  columns.forEach((column, i) => {
    let apart = i > 0 && column.col > columns[i - 1]!.col + 1
    for (let col = (columns[i - 1]?.col ?? 0) + 1; apart && col < column.col; col++) apart = empty(col)
    if (!i || apart) found.push([])
    found.at(-1)!.push(column)
  })
  return found
}

/** The lists of a sheet without tables, where it clearly has them. */
function plainLists(book: RawBook, sheet: RawSheet, rows: Rows, seen: number): Block[] {
  const columns = sheet.columns.flatMap((c) => (c.header === null ? [] : [{ col: c.col, name: c.header }]))
  if (columns.length < 3) return []
  const header = [...rows].find(([, cells]) => columns.every((c) => String(cells.get(c.col)?.value) === c.name))
  if (!header) return []
  const found = runs(sheet, rows, header[0], columns)
  const blocks = found.flatMap((run) => plainList(book, sheet, rows, seen, header[0], run) ?? [])
  // Side by side, the end of the sheet may be the end of another list.
  return book.big && found.length > 1 ? blocks.filter((b) => b.last <= seen) : blocks
}

/** A year, also inside a text and in Bangla digits. */
const hasYear = (name: string) => /(?<!\d)(19|20)\d\d(?!\d)/.test(name.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x9e6)))

function plainList(book: RawBook, sheet: RawSheet, rows: Rows, seen: number, top: number, columns: Column[]): Block | undefined {
  // Two or more years head a statement or a forecast, not a list.
  if (columns.length < 3 || new Set(columns.map((c) => c.name)).size < columns.length || columns.filter((c) => hasYear(c.name)).length > 1) return undefined
  const covered = coveredBy(sheet, rows, columns)
  const isFilled = (row: number, col: number) => shows(rows.get(row)?.get(col)) || covered.has(cellKey(row, col))
  let last = top
  let leftOut: string | undefined
  while (columns.some((c) => isFilled(last + 1, c.col))) last++
  // A big book keeps only the first rows. When the list runs past them, its end is the end of the sheet.
  if (book.big && last >= seen) last = sheet.rowCount
  /** A sum of a block above it in its own column is a total. A balance that adds to the cell above is one of the rows. */
  const isTotal = (row: number, col: number) => {
    const formula = rows.get(row)?.get(col)?.formula
    if (formula === undefined || !/^(SUM|SUBTOTAL)\(/i.test(formula)) return false
    return listRefs(formula, sheet.name, book, { row, col }).some((a) => a.sheet === sheet.name && a.c1 <= col && a.c2 >= col && Math.min(a.r2, row - 1) > a.r1)
  }
  for (let row = top + 1; row <= Math.min(last, seen); row++) {
    if (columns.some((c) => isTotal(row, c.col))) {
      last = row - 1
      break
    }
    // One filled cell is a section heading, as statements and forms have them, also when it is merged across its row.
    const filled = columns.filter((c) => shows(rows.get(row)?.get(c.col)) || covered.get(cellKey(row, c.col)))
    if (filled.length !== 1 || !shows(rows.get(row)?.get(filled[0]!.col))) continue
    if (row !== last) return undefined
    // On the last line it is a note, the title of what comes next, or an unfinished entry.
    leftOut = `${columnLetters(filled[0]!.col)}${row}`
    last--
  }
  return last - top < 5 ? undefined : { top, first: top + 1, last, columns, leftOut }
}

/** What a column of numbers of one kind holds, as its cells show it. `different` is how many values there are. */
function numbersHeld(book: RawBook, numbers: RawCell[], min: RawCell, max: RawCell, different: number): Holds {
  const text = (c: RawCell) => shown(book, c.value!, c.numFmt).value
  const [low, high] = [min.value as number, max.value as number]
  const one = text(min)
  // Most often all of them are the same, and working out a text is slow.
  if (one === text(max) && numbers.every((c) => (c.value === low && c.numFmt === min.numFmt) || text(c) === one)) {
    if (!one) return { kind: 'not-shown' }
    return { kind: 'only', value: low, ...(min.numFmt !== undefined && { numFmt: min.numFmt }) }
  }
  if (low === high) return { kind: 'same-number' }
  // The lowest number of each format that is below zero, for those that leave out the minus.
  const below = new Map<string | undefined, number>()
  for (const c of numbers) if ((c.value as number) < (below.get(c.numFmt) ?? 0)) below.set(c.numFmt, c.value as number)
  const plain = one && text(max) && ![...below].some(([numFmt, value]) => hidesMinus(book, value, numFmt))
  if (!plain || !readsUp(book, [low, min.numFmt], [high, max.numFmt])) return { kind: 'different', count: different }
  return { kind: 'numbers', min: low, max: high, ...(min.numFmt !== undefined && { minFmt: min.numFmt }), ...(max.numFmt !== undefined && { maxFmt: max.numFmt }) }
}

/** `known` keeps the kind of each format, as working it out for every number is slow. */
function profile(book: RawBook, sheet: RawSheet, rows: Rows, seen: number, known: Map<string | undefined, string>, { top, first, last, columns, table, leftOut }: Block) {
  const length = last - first + 1
  const covered = coveredBy(sheet, rows, columns)
  const past = book.big && last > seen
  // Where a plain list ends is then unknown, and a table without its header row has cells that cannot be told apart.
  const unsure = past && (!table || top > seen)
  const merged = past ? sheet.merges.flatMap((m) => parseArea(sheet.name, m) ?? []).filter((a) => a.r2 >= first && a.r1 <= last) : []
  let filled = 0
  const profiles = columns.map(({ col, name }) => {
    const values: unknown[] = []
    const numbers: RawCell[] = []
    let count = 0
    /** A result without a stored value, and a cell under a merged one: both show something we do not have. */
    let noResult = false
    let covers = false
    /** The lowest and highest number with their own formats, and the kinds of all the formats. */
    let min: RawCell | undefined
    let max: RawCell | undefined
    const kinds = new Set<string>()
    if (!past) {
      for (let row = first; row <= last; row++) {
        const cell = rows.get(row)?.get(col)
        const shown = shows(cell)
        if (!shown && !covered.has(cellKey(row, col))) continue
        count++
        if (!shown) covers = true
        else if (cell!.value === undefined) noResult = true
        else {
          if (typeof cell!.value === 'number') {
            numbers.push(cell!)
            let kind = known.get(cell!.numFmt)
            if (kind === undefined) known.set(cell!.numFmt, (kind = formatKind(cell!.numFmt)))
            kinds.add(kind)
            if (!min || cell!.value < (min.value as number)) min = cell
            if (!max || cell!.value > (max.value as number)) max = cell
          }
          values.push(cell!.value)
        }
      }
    } else {
      // Only the column's totals cover the rows that were not kept.
      count = sheet.columns.find((c) => c.col === col)?.filled ?? 0
      for (let row = 1; row < first; row++) if (rows.get(row)?.has(col)) count--
      count = Math.min(length, count)
    }
    filled += count
    const column: List['columns'][number] = { name }
    // In a big book, cells below the list or merged cells that were not kept would make the number wrong.
    if (!book.big || (!unsure && last >= sheet.rowCount && !merged.some((a) => col >= a.c1 && col <= a.c2))) column.blanks = length - count
    // Past the kept rows nothing is known of what the column holds.
    if (past) return column
    const times = new Map<string, number>()
    for (const v of values) if (typeof v === 'string') times.set(v, (times.get(v) ?? 0) + 1)
    const whole = !noResult && values.length > 0
    // An error is told apart by its code.
    const distinct = new Set(values.map((v) => JSON.stringify(v)))
    const types = new Set(values.map((v) => typeof v))
    const texts = types.size === 1 && types.has('string')
    if (whole && !covers && texts && times.size <= 12 && times.size * 2 <= values.length) column.counts = [...times].sort((a, b) => b[1] - a[1])
    else if (noResult) column.holds = { kind: 'unknown' }
    else if (!count) column.holds = { kind: 'nothing' }
    // Wholly under merged cells of another column.
    else if (!whole) column.holds = { kind: 'unknown' }
    else if (types.size > 1) column.holds = { kind: 'other' }
    else if (types.has('number'))
      column.holds = kinds.size > 1 ? { kind: 'different-kinds' } : numbersHeld(book, numbers, min!, max!, distinct.size)
    else if (distinct.size === 1) column.holds = { kind: 'only', value: values[0] as Value }
    // A merged cell shows its value in several rows, so these are then not all different.
    else if (texts && !covers && distinct.size === values.length) column.holds = { kind: 'all-different' }
    else column.holds = { kind: 'different', count: distinct.size }
    return column
  })
  const ref = `${columnLetters(columns[0]!.col)}${top}:${columnLetters(columns.at(-1)!.col)}${last}`
  return { filled, list: { sheet: sheet.name, ref, rows: length, columns: profiles, ...(leftOut && { leftOut }), ...(book.big && table && { table }) } }
}

export function profileLists(book: RawBook): List[] {
  const known = new Map<string | undefined, string>()
  return book.sheets.flatMap((sheet) => {
    const rows = new Map<number, Map<number, RawCell>>()
    let seen = 0
    for (const cell of sheet.cells) {
      let row = rows.get(cell.row)
      if (!row) rows.set(cell.row, (row = new Map()))
      row.set(cell.col, cell)
      seen = Math.max(seen, cell.row)
    }
    if (sheet.tables.length)
      return sheet.tables.flatMap((table) => {
        const area = parseArea(sheet.name, table.ref)
        if (!area) return []
        // The names stored in a table can be out of date, so the header cell comes first.
        const columns = table.columns.map((stored, i) => {
          const header = table.headerRows ? rows.get(area.r1)?.get(area.c1 + i)?.value : undefined
          return { col: area.c1 + i, name: typeof header === 'string' && header ? header : stored }
        })
        return columns.length ? [profile(book, sheet, rows, seen, known, { top: area.r1, first: area.r1 + table.headerRows, last: area.r2 - table.totalsRows, columns, table: true }).list] : []
      })
    return plainLists(book, sheet, rows, seen).flatMap((block) => {
      const { filled, list } = profile(book, sheet, rows, seen, known, block)
      return filled >= 0.6 * list.rows * list.columns.length ? [list] : []
    })
  })
}
