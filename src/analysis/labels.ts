// Guesses what a cell is called from the text around it, and says in plain words what a formula does.
import { isResult } from '../engine/graph'
import { ADDRESS, columnLetters, type Area, listRefs, parseArea } from '../package/refs'
import { key, type CellRef, type RawBook, type RawCell, type RawSheet, sheetTitle, type Value } from '../types'
import { formatValue, isDateFormat } from './format'

type Label = { text: string; source: 'left' | 'above' | 'both' | 'corrected' | 'none' }
type Part = { label: string; ref: string; area: Area; value: Value; numFmt?: string; noResult?: true /* a formula without a stored result */ }

/** Longer text is a note. */
const MAX_LABEL = 80
/** Words that stand where a value is still missing. */
const PLACEHOLDERS = new Set(['TBC', 'TBD', 'TBA', 'N/A', 'NA', 'NIL', 'NONE', 'PENDING', 'UNKNOWN'])

/** `at` is the last row or column a label covers. `top` is the first header of the unbroken run of texts it is in. */
type Left = { row: number; from: number; at: number; text: string }
type Above = { col: number; at: number; from: number; text: string; words: boolean; data: boolean; top: string; repeats: boolean; wide: boolean; missing: boolean }
type Index = { rows: Map<number, RawCell[]>; left: Map<number, Left[]>; above: Map<number, Above[]>; texts: Map<number, number>; categories: Set<number>; lone?: number /* the only column with numbers, all under one heading */ }

function add<T>(map: Map<number, T[]>, at: number, item: T) {
  const list = map.get(at)
  if (list) list.push(item)
  else map.set(at, [item])
}

/** How many items of a sorted list lie before `limit`. */
function before<T>(list: T[], limit: number, position: (item: T) => number) {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (position(list[middle]!) < limit) low = middle + 1
    else high = middle
  }
  return low
}

function cellAt(rows: Index['rows'], row: number, col: number): RawCell | undefined {
  const list = rows.get(row) ?? []
  const cell = list[before(list, col, (c) => c.col)]
  return cell?.col === col ? cell : undefined
}

/** The columns whose texts mostly repeat, such as "per year" or "North". They sort rows and do not name them. */
function categoryColumns(columns: Map<number, RawCell[]>) {
  const categories = new Set<number>()
  const totals = new Map<number, number>()
  for (const [col, list] of columns) {
    const times = new Map<string, number>()
    for (const { value } of list) if (typeof value === 'string' && value.trim()) times.set(value.trim(), (times.get(value.trim()) ?? 0) + 1)
    let [once, texts] = [0, 0]
    for (const count of times.values()) {
      texts += count
      if (count === 1) once++
    }
    if (texts && once * 2 <= texts) categories.add(col)
    totals.set(col, texts)
  }
  return { categories, texts: totals }
}

const isFilled = (cell: RawCell | undefined) => cell?.value !== undefined && cell.value !== ''

const isPlaceholder = (text: string) => PLACEHOLDERS.has(text.toUpperCase())
/** A number typed as text, or a missing value. It names a row only when nothing else does. */
const isAmount = (text: string) => isPlaceholder(text) || /^[-+(]*[\d,]*\.?\d+\s*%?\)?$/.test(text)

/** A placeholder, a number typed as text or "n/a ..." that stands among the numbers of its column. */
function isMissing(rows: Index['rows'], text: string, row: number, col: number) {
  const number = (at: number) => typeof cellAt(rows, at, col)?.value === 'number'
  return (isAmount(text) || /^n\/a/i.test(text)) && (number(row - 1) || number(row + 1))
}

/** The nearest text to the left that names the row, or else the nearest of all. Missing values come last. */
function rowLabel({ rows, left, texts, categories }: Index, r: CellRef): Left | undefined {
  const inRow = left.get(r.row) ?? []
  const last = before(inRow, r.col, (l) => l.at) - 1
  let nearest: Left | undefined
  let seen: Left | undefined
  // A blank with something above or below it is a gap inside a table, not between two.
  const inTable = (col: number) => [r.row, r.row - 1, r.row + 1].some((row) => isFilled(cellAt(rows, row, col)))
  for (let i = last; i >= 0; i--) {
    const item = inRow[i]!
    const missing = isMissing(rows, item.text, r.row, item.from)
    // Until something else has been seen, a missing value does not show where the table ends.
    if (missing && !seen) continue
    if (!missing) seen ??= item
    if (!missing && !isAmount(item.text)) {
      // "3.1a" further left is a number for the row, not its name.
      // A column with few texts, such as a region written once or a remark, does not take over from a category.
      const standsIn = () => /[\p{L}\p{M}]{3}/u.test(item.text) && texts.get(item.from)! >= 0.75 * texts.get(nearest!.from)!
      if (!categories.has(item.from) && (!nearest || standsIn())) return item
      nearest ??= item
    }
    // Beyond an empty cell may stand another table.
    let col = (inRow[i - 1]?.at ?? item.from) + 1
    while (col < item.from && inTable(col)) col++
    if (col < item.from) break
  }
  return nearest ?? seen ?? inRow[last]
}

/** What a typed number could be a header as. */
export function headingKind({ value, numFmt }: RawCell): 'year' | 'date' | undefined {
  if (typeof value !== 'number') return undefined
  if (isDateFormat(numFmt)) return 'date'
  // `0"E"` marks a year as an estimate.
  const unformatted = !numFmt || numFmt === 'General' || /^0("[^"]*")?$/.test(numFmt)
  return unformatted && Number.isInteger(value) && value >= 1900 && value <= 2100 ? 'year' : undefined
}

/** The first filled cell of a row, when it is a text. */
function startingText(row: RawCell[]) {
  const first = row.find((c) => isFilled(c))
  return typeof first?.value === 'string' ? first : undefined
}

/** Whether what stands directly above a number shows that it is data. */
function underData(rows: Index['rows'], merges: Map<string, Area>, cell: RawCell) {
  let top = cell
  let over = cellAt(rows, top.row - 1, top.col)
  // Dates often stand in two rows, such as a start and an end, so what counts is what is above them all.
  while (over && headingKind(cell) === 'date' && headingKind(over) === 'date') [top, over] = [over, cellAt(rows, over.row - 1, over.col)]
  if (!over) return false
  if (headingKind(over) === headingKind(cell)) return true
  if (typeof over.value !== 'string' || !over.value) return false
  // A title merged across columns groups the headers under it.
  if ((merges.get(`${over.row}:${over.col}`)?.c2 ?? over.col) > over.col) return false
  // Two or more rows of dates under one column name are a list.
  if (top !== cell) return true
  const row = rows.get(over.row)!
  // A group title such as "Budget" repeats over its years. A column name over an amount does not.
  if (row.filter((c) => c.value === over.value).length > 1) return false
  const start = startingText(row)
  return start !== undefined && start.col === startingText(rows.get(top.row)!)?.col
}

/**
 * Years and dates that head their columns: one stands beside the next in its row, and the cell under it is not another.
 * A lone one is more likely an amount, and one above another is a column of data.
 */
function headings(rows: Index['rows'], columns: Map<number, RawCell[]>, merges: Map<string, Area>) {
  const found = new Set<RawCell>()
  const under = new Map<RawCell, RawCell>()
  for (const list of columns.values()) {
    const filled = list.filter((c) => c.value !== undefined && c.value !== '')
    filled.forEach((c, i) => i + 1 < filled.length && under.set(c, filled[i + 1]!))
  }
  for (const list of rows.values()) {
    const numbers = list.filter((c) => typeof c.value === 'number')
    numbers.forEach((cell, i) => {
      const kind = headingKind(cell)
      const next = under.get(cell)
      if (!kind || (next && headingKind(next) === kind) || underData(rows, merges, cell)) return
      const pairs = (other: RawCell | undefined) => {
        if (!other || headingKind(other) !== kind) return false
        const gap = Math.abs((other.value as number) - (cell.value as number))
        return kind === 'year' ? gap === 1 : gap > 0
      }
      if (pairs(numbers[i - 1]) || pairs(numbers[i + 1])) found.add(cell)
    })
  }
  return found
}

function buildIndex(sheet: RawSheet, date1904: boolean): Index {
  const rows = new Map<number, RawCell[]>()
  const columns = new Map<number, RawCell[]>()
  for (const cell of sheet.cells) {
    add(rows, cell.row, cell)
    add(columns, cell.col, cell)
  }
  for (const list of rows.values()) list.sort((a, b) => a.col - b.col)
  for (const list of columns.values()) list.sort((a, b) => a.row - b.row)

  const merges = new Map<string, Area>()
  for (const merge of sheet.merges) {
    const area = parseArea(sheet.name, merge)
    if (area) merges.set(`${area.r1}:${area.c1}`, area)
  }
  const headers = headings(rows, columns, merges)
  const isNumber = (cell: RawCell | undefined) => typeof cell?.value === 'number' && !headers.has(cell)

  const left = new Map<number, Left[]>()
  const above = new Map<number, Above[]>()
  for (const list of rows.values()) {
    const data = list.some(isNumber)
    const times = new Map<Value | undefined, number>()
    for (const { value } of list) times.set(value, (times.get(value) ?? 0) + 1)
    for (const cell of list) {
      const { row, col, value, numFmt } = cell
      const words = typeof value === 'string'
      let text: string | undefined
      if (words) text = value.replace(/\s+/g, ' ').trim()
      else if (headers.has(cell)) {
        const shown = formatValue(value!, numFmt, date1904)
        if (shown.exact) text = shown.text
      }
      if (!text || text.length > MAX_LABEL || !/[\p{L}\p{N}#]/u.test(text)) continue
      const { r2, c2 } = merges.get(`${row}:${col}`) ?? { r2: row, c2: col }
      if (words) for (let r = row; r <= Math.min(r2, sheet.rowCount); r++) add(left, r, { row, from: col, at: c2, text })
      // Text in or right under a row of typed numbers is part of the data.
      const head = { col, at: r2, from: row, text, words, data: words && (data || isNumber(cellAt(rows, row - 1, col))), top: text, repeats: times.get(value)! > 1, wide: c2 > col, missing: words && isPlaceholder(text) }
      for (let c = col; c <= Math.min(c2, Math.max(col, sheet.colCount)); c++) add(above, c, { ...head })
    }
  }
  for (const list of left.values()) list.sort((a, b) => a.at - b.at)
  for (const [col, list] of above) {
    list.sort((a, b) => a.at - b.at)
    let top: string | undefined
    list.forEach((head, i) => {
      const previous = list[i - 1]
      const underText = head.words && previous?.words && previous.at === head.from - 1
      // Under a header of its own column a placeholder is a missing value. Elsewhere, such as under a title, it can be a header.
      if (head.missing && previous && previous.at === head.from - 1 && !previous.wide) head.data = true
      if (!underText) top = undefined
      if (head.words && !head.data) head.top = top ??= head.text
    })
    const heads = list.filter((head) => !head.data)
    // "Latest" under "Income" and "Latest" under "Loans" need both words.
    heads.forEach((head, i) => {
      const over = heads[i - 1]
      if (head.repeats && over?.at === head.from - 1) head.text = `${over.text}, ${head.text}`
    })
    above.set(col, heads)
  }
  // A formula without a stored result may give a number.
  const counts = (c: RawCell) => isNumber(c) || (c.value === undefined && isResult(c))
  const numbered = new Set(sheet.cells.filter(counts).map((c) => c.col))
  let lone: number | undefined
  if (numbered.size === 1) {
    const [col] = numbered as Set<number> & Iterable<number>
    const heads = above.get(col!) ?? []
    const over = new Set(columns.get(col!)!.filter(counts).map((c) => heads[before(heads, c.row, (a) => a.at) - 1]))
    if (over.size === 1) lone = col
  }
  return { rows, left, above, lone, ...categoryColumns(columns) }
}

const indexes = new WeakMap<RawSheet, Index>()

function indexFor(sheet: RawSheet, date1904: boolean): Index {
  let index = indexes.get(sheet)
  if (!index) indexes.set(sheet, (index = buildIndex(sheet, date1904)))
  return index
}

const address = (row: number, col: number) => columnLetters(col) + row

/** The texts that name a cell, the one of its row first. */
function namesOf(book: RawBook, r: CellRef): { found: string[]; left?: Left; above?: Above } {
  const sheet = book.sheets.find((s) => s.name === r.sheet)
  const found: string[] = []
  let left: Left | undefined
  let above: Above | undefined
  if (sheet) {
    const index = indexFor(sheet, book.date1904)
    left = rowLabel(index, r)
    const inColumn = index.above.get(r.col) ?? []
    above = inColumn[before(inColumn, r.row, (a) => a.at) - 1]
    if (left) found.push(left.text)
    if (above) {
      const value = cellAt(index.rows, r.row, r.col)?.value
      // A text in a list is headed by the top of the list, not by the entry before it.
      const heading = typeof value === 'string' ? above.top : above.text
      // Beside a name of the row, a heading adds nothing when it says the same, or when it heads all the numbers there
      // are. A very large file keeps only some cells, so it cannot tell.
      const alone = typeof value === 'number' && !book.big && index.lone === r.col
      if (left && (alone || heading.toLowerCase() === left.text.toLowerCase())) above = undefined
      else found.push(heading)
    }
  }
  return { found, ...(left && { left }), ...(above && { above }) }
}

/** The cells whose texts name a cell. */
export function namedBy(book: RawBook, r: CellRef): CellRef[] {
  const { left, above } = namesOf(book, r)
  return [...(left ? [{ sheet: r.sheet, row: left.row, col: left.from }] : []), ...(above ? [{ sheet: r.sheet, row: above.from, col: above.col }] : [])]
}

export function labelFor(book: RawBook, r: CellRef, corrections: Record<string, string>): Label {
  const corrected = corrections[key(r)]
  if (corrected !== undefined) return { text: corrected, source: 'corrected' }
  const { found, left, above } = namesOf(book, r)
  if (!found.length) return { text: address(r.row, r.col), source: 'none' }
  return { text: found.join(', '), source: left && above ? 'both' : left ? 'left' : 'above' }
}

// Explaining a formula

export type Node =
  | { type: 'number'; value: number; percent?: true }
  | { type: 'text'; value: string }
  | { type: 'truth'; value: boolean }
  | { type: 'ref'; area: Area }
  | { type: 'call'; name: string; args: Node[] }
  | { type: 'minus'; of: Node }
  | { type: 'pair'; op: string; a: Node; b: Node }

/** A longer formula does not make a sentence anyone can read. */
const MAX_EXPLAINED = 500
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`
const TOKEN = new RegExp(
  String.raw`\s*(?:(?<text>"(?:[^"]|"")*")|(?<ref>(?:(?:'(?:[^']|'')+'|[\p{L}\p{M}\p{N}_.\u200c\u200d]+)!)?(?:${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)(?![\p{L}\p{M}\p{N}_.(!]))|(?<call>[A-Za-z_][A-Za-z0-9_.]*)\(|(?<truth>TRUE|FALSE|true|false)(?![\p{L}\p{M}\p{N}_.\\?(!])|(?<number>(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?)|(?<sign><>|<=|>=|[-+*/^=<>(),&%]))`,
  'uy',
)
/** A defined name, read only where names are asked for. */
const NAME_TOKEN = /\s*(?<name>[\p{L}_\\][\p{L}\p{M}\p{N}_.\\?\u200c\u200d]*)(?![\p{L}\p{M}\p{N}_.\\?(!\[\u200c\u200d])/uy
/** A name stored as one reference, not as a formula. */
const REFERENCE = new RegExp(String.raw`^\s*${ADDRESS}\s*$`, 'u')
const LEVELS: Record<string, number> = { '=': 0, '<>': 0, '<': 0, '>': 0, '<=': 0, '>=': 0, '&': 1, '+': 2, '-': 2, '*': 3, '/': 3, '^': 4 }

/** Undefined for anything outside the small part of Excel's language that can be explained. */
function parse(formula: string, resolve: (ref: string) => Area | undefined, names: boolean): Node | undefined {
  const tokens: Record<string, string | undefined>[] = []
  const text = formula.trimEnd()
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex
    let match = TOKEN.exec(text)
    if (!match && names) {
      NAME_TOKEN.lastIndex = at
      match = NAME_TOKEN.exec(text)
      TOKEN.lastIndex = NAME_TOKEN.lastIndex
    }
    if (!match) return undefined
    tokens.push(match.groups!)
  }
  let next = 0
  const take = (sign: string) => tokens[next]?.sign === sign && ++next > 0

  function expression(level: number): Node | undefined {
    if (level > 4) return operand()
    let a = expression(level + 1)
    let sign = tokens[next]?.sign
    while (a && sign && LEVELS[sign] === level) {
      next++
      const b = expression(level + 1)
      a = b && { type: 'pair', op: sign, a, b }
      sign = tokens[next]?.sign
    }
    return a
  }

  function operand(): Node | undefined {
    const token = tokens[next++]
    if (!token) return undefined
    if (token.number) return take('%') ? { type: 'number', value: Number(token.number) / 100, percent: true } : { type: 'number', value: Number(token.number) }
    if (token.truth) return { type: 'truth', value: token.truth.toUpperCase() === 'TRUE' }
    if (token.text) return { type: 'text', value: token.text.slice(1, -1).replaceAll('""', '"') }
    const written = token.ref ?? token.name
    if (written) {
      const area = resolve(written)
      return area && { type: 'ref', area }
    }
    if (token.call) {
      const args: Node[] = []
      do {
        const arg = expression(0)
        if (!arg) return undefined
        args.push(arg)
      } while (take(','))
      return take(')') ? { type: 'call', name: token.call.toUpperCase().replace(/^_XLFN\./, ''), args } : undefined
    }
    if (token.sign === '(') {
      const inside = expression(0)
      return take(')') ? inside : undefined
    }
    if (token.sign === '+') return operand()
    if (token.sign !== '-') return undefined
    const of = operand()
    return of && { type: 'minus', of }
  }

  const tree = expression(0)
  return next === tokens.length ? tree : undefined
}

export const isSingle = (a: Area) => a.r1 === a.r2 && a.c1 === a.c2
const isColumns = (a: Area) => a.r1 === 1 && a.r2 === 1048576
const isRows = (a: Area) => a.c1 === 1 && a.c2 === 16384
const isWhole = (a: Area) => isColumns(a) || isRows(a)

export function areaAddress(a: Area) {
  if (isColumns(a)) return `${columnLetters(a.c1)}:${columnLetters(a.c2)}`
  if (isRows(a)) return `${a.r1}:${a.r2}`
  return isSingle(a) ? address(a.r1, a.c1) : `${address(a.r1, a.c1)}:${address(a.r2, a.c2)}`
}

/** What a cell or block is called, for a formula on the sheet `home`. */
export function areaName(book: RawBook, a: Area, home: string, corrections: Record<string, string>) {
  const at = (row: number, col: number) => labelFor(book, { sheet: a.sheet, row, col }, corrections).text
  const on = a.sheet === home ? '' : ` on sheet ${sheetTitle(a.sheet)}`
  if (isWhole(a)) {
    const [word, from, to] = isColumns(a) ? ['column', columnLetters(a.c1), columnLetters(a.c2)] : ['row', a.r1, a.r2]
    return (from === to ? `${word} ${from}` : `${word}s ${from} to ${to}`) + on
  }
  const first = at(a.r1, a.c1)
  if (isSingle(a)) return first + on
  const last = at(a.r2, a.c2)
  // Both ends under one header say nothing about where the block starts and stops.
  return (first === last ? `${address(a.r1, a.c1)} to ${address(a.r2, a.c2)} (${first})` : between(first, last)) + on
}

/** From one name to another. What both begin or end with, such as the row or the heading, is said once. */
function between(first: string, last: string) {
  const breaks = [...first.matchAll(/, /g)].map((m) => m.index)
  const end = breaks.find((i) => last.endsWith(first.slice(i)))
  if (end) return `${first.slice(0, end)} to ${last}`
  const start = breaks.filter((i) => last.startsWith(first.slice(0, i + 2))).at(-1)
  return `${first} to ${start ? last.slice(start + 2) : last}`
}

const WORDS: Record<string, string> = { '+': 'plus', '-': 'minus', '*': 'times', '/': 'divided by', '^': 'to the power of' }
const COMPARE: Record<string, string> = { '=': 'is', '<>': 'is not', '>': 'is more than', '<': 'is less than', '>=': 'is at least', '<=': 'is at most' }
/** How a sentence starts for one block and for several things, and what the function gives within one. */
const AGGREGATES: Record<string, [one: string, several: string, within: string]> = {
  SUM: ['Adds up', 'Adds up', 'the total of'],
  AVERAGE: ['Takes the average of', 'Takes the average of', 'the average of'],
  MIN: ['Finds the smallest number in', 'Finds the smallest of', 'the smallest of'],
  MAX: ['Finds the largest number in', 'Finds the largest of', 'the largest of'],
}

const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]!)
const all = <T>(items: (T | undefined)[]): T[] | undefined => (items.includes(undefined) ? undefined : (items as T[]))

/** More things than this in one list are not said, and neither is a sentence longer than this. */
const MAX_ITEMS = 5
const MAX_SENTENCE = 600

/** The sentence for a parsed formula, or undefined when it cannot all be said. */
function describe(tree: Node, name: (a: Area) => string): string | undefined {
  const numeral = (n: Node & { type: 'number' }) => (n.percent ? `${Number((n.value * 100).toPrecision(12))}%` : String(n.value))
  /** A single cell, number or text. */
  function value(n: Node): string | undefined {
    if (n.type === 'number') return numeral(n)
    if (n.type === 'truth') return n.value ? 'TRUE' : 'FALSE'
    if (n.type === 'text') return n.value ? `"${n.value}"` : 'nothing'
    if (n.type === 'ref' && isSingle(n.area)) return name(n.area)
    return undefined
  }
  /** Functions whose words can stand in a list as they are. Those of the others hold an "and", an "if" or a "where". */
  const PLAIN = new Set(['LEFT', 'RIGHT', 'TEXT', 'UPPER', 'LOWER', 'TRIM', 'ABS', 'ROUND', 'COUNT', 'COUNTA'])
  const TEXTS = new Set(['LEFT', 'RIGHT', 'TEXT', 'UPPER', 'LOWER', 'TRIM'])
  const NUMBERS = new Set([...Object.keys(AGGREGATES), 'ABS', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'COUNT', 'COUNTA', 'COUNTIF', 'COUNTIFS', 'SUMIF', 'SUMIFS', 'SUMPRODUCT'])
  const givesText = (n: Node) => n.type === 'text' || (n.type === 'pair' && n.op === '&') || (n.type === 'call' && TEXTS.has(n.name))
  const givesNumber = (n: Node) => n.type === 'number' || n.type === 'minus' || (n.type === 'pair' && !!WORDS[n.op]) || (n.type === 'call' && NUMBERS.has(n.name))
  const isWords = (n: Node) => n.type === 'text' || n.type === 'truth' || (n.type === 'pair' && n.op === '&')
  /** A value, arithmetic on values, or what a function gives. */
  function sum(n: Node): string | undefined {
    if (n.type === 'call') return given(n.name, n.args)
    if (n.type === 'minus') {
      const of = sum(n.of)
      if (of === undefined || isWords(n.of)) return undefined
      return `minus ${n.of.type === 'pair' || n.of.type === 'minus' || n.of.type === 'call' ? `(${of})` : of}`
    }
    if (n.type !== 'pair') return value(n)
    if (n.op === '&') {
      const parts = joined(n)
      return parts && `${list(parts)} as one text`
    }
    const level = LEVELS[n.op]!
    const side = (child: Node, right: boolean) => {
      const said = isWords(child) ? undefined : sum(child)
      // Brackets wherever reading from left to right could give another result.
      const bracket = child.type === 'minus' || child.type === 'call' || (child.type === 'pair' && (right || LEVELS[child.op] !== level || n.op === '^'))
      return said === undefined || !bracket ? said : `(${said})`
    }
    const [a, b] = [side(n.a, false), side(n.b, true)]
    return WORDS[n.op] && a !== undefined && b !== undefined ? `${a} ${WORDS[n.op]} ${b}` : undefined
  }
  /** What stands in a list or before "to 2 decimal places", in brackets where it would run into the words around it. */
  function apiece(n: Node): string | undefined {
    const said = isWords(n) ? undefined : sum(n)
    return said !== undefined && (n.type === 'pair' || n.type === 'minus' || (n.type === 'call' && !PLAIN.has(n.name))) ? `(${said})` : said
  }
  /** The parts of a text that is put together. An empty text adds nothing. */
  function joined(n: Node): string[] | undefined {
    const leaves = (n: Node): Node[] => (n.type === 'pair' && n.op === '&' ? [...leaves(n.a), ...leaves(n.b)] : [n])
    const parts = leaves(n).filter((part) => part.type !== 'text' || part.value)
    if (!parts.length || parts.length > 2 * MAX_ITEMS) return undefined
    return all(parts.map((part) => (part.type === 'text' && !part.value.trim() ? (part.value === ' ' ? 'a space' : 'some space') : part.type === 'text' ? value(part) : apiece(part))))
  }
  const from = (n: Node) => (n.type === 'ref' ? name(n.area) : undefined)
  const cells = (a: Area) => (isWhole(a) ? name(a) : `the cells from ${name(a)}`)
  const sameShape = (a: Area, b: Area) => a.r2 - a.r1 === b.r2 - b.r1 && a.c2 - a.c1 === b.c2 - b.c1
  /** Both down a column or both along a row. */
  const sameWay = (a: Node, b: Node) =>
    a.type === 'ref' && b.type === 'ref' && ((a.area.c1 === a.area.c2 && b.area.c1 === b.area.c2) || (a.area.r1 === a.area.r2 && b.area.r1 === b.area.r2))
  /** Two lines of cells of one length, as a lookup needs. */
  const lines = (a: Node, b: Node) => {
    if (a.type !== 'ref' || b.type !== 'ref') return false
    const size = ({ area: x }: typeof a) => (x.r1 === x.r2 ? x.c2 - x.c1 : x.c1 === x.c2 ? x.r2 - x.r1 : -1)
    return size(a) >= 0 && size(a) === size(b)
  }

  function criterion(n: Node): string | undefined {
    if (n.type === 'ref') return isSingle(n.area) ? `matches ${name(n.area)}` : undefined
    // ">" & a cell
    if (n.type === 'pair' && n.op === '&' && n.a.type === 'text' && n.b.type === 'ref' && isSingle(n.b.area)) return COMPARE[n.a.value] && `${COMPARE[n.a.value]} ${name(n.b.area)}`
    if (n.type !== 'text') return n.type === 'number' ? `is ${numeral(n)}` : undefined
    const [, op, wanted = ''] = /^(<>|<=|>=|[<>=])?(.*)$/s.exec(n.value)!
    // Empty criteria follow rules of their own.
    if (!wanted) return undefined
    if (/[*?~]/.test(wanted)) return pattern(op, wanted)
    return `${COMPARE[op ?? '=']} ${/^-?\d+(\.\d+)?$/.test(wanted) ? wanted : `"${wanted}"`}`
  }

  /** A star at one end or both of a text. Any other use of the wildcards is not said. */
  function pattern(op: string | undefined, wanted: string): string | undefined {
    const [, front, text, back] = /^(\*?)([^*?~]+)(\*?)$/s.exec(wanted) ?? []
    if (!text || (op !== undefined && op !== '<>')) return undefined
    const does = front && back ? 'contains' : back ? 'starts with' : 'ends with'
    // A star matches text only, never a number.
    return `${op ? 'is not' : 'is'} a text that ${does} "${text}"`
  }

  /** `range, criterion` pairs, as SUMIFS and COUNTIFS take them. */
  function conditions(args: Node[], shape: Area): { range: string; test: string }[] | undefined {
    if (!args.length || args.length % 2) return undefined
    const found = []
    for (let i = 0; i < args.length; i += 2) {
      const range = args[i]!
      const test = criterion(args[i + 1]!)
      if (range.type !== 'ref' || !sameShape(range.area, shape) || test === undefined) return undefined
      found.push({ range: name(range.area), test })
    }
    return found
  }

  /** As SUMIFS takes them: the numbers, then pairs of a range and a test. */
  function added(numbers: Node | undefined, tests: Node[]): { numbers: string; where: string } | undefined {
    if (numbers?.type !== 'ref') return undefined
    const found = conditions(tests, numbers.area)
    return found && { numbers: `the numbers from ${name(numbers.area)}`, where: list(found.map((c) => `the matching cell from ${c.range} ${c.test}`)) }
  }

  /** What is counted, after "Counts". */
  function counts(args: Node[]): string | undefined {
    const first = args[0]
    if (first?.type !== 'ref') return undefined
    const found = conditions(args, first.area)
    if (!found) return undefined
    if (found.length === 1) return `how often a cell from ${found[0]!.range} ${found[0]!.test}`
    return `the places where ${list(found.map((c, i) => `the ${i ? 'matching ' : ''}cell from ${c.range} ${c.test}`))}`
  }

  /** What has to be so, as in "Rent is more than 5". `not` says the opposite of a test that has only one part. */
  function test(n: Node, not = false): string | undefined {
    if (n.type === 'call') {
      const [first, second] = n.args
      if ((n.name === 'AND' || n.name === 'OR') && !not) {
        // One within the other could be read in two ways.
        if (n.args.length > MAX_ITEMS || n.args.some((arg) => arg.type === 'call' && (arg.name === 'AND' || arg.name === 'OR'))) return undefined
        return all(n.args.map((arg) => test(arg)))?.join(n.name === 'AND' ? ' and ' : ' or ')
      }
      if (n.name === 'NOT' && n.args.length === 1) return test(first!, !not)
      if (n.args.length !== 1 || second) return undefined
      const is = not ? 'is not' : 'is'
      const what = { ISBLANK: `${is} empty`, ISNUMBER: `${is} a number`, ISTEXT: `${is} a text`, ISERROR: `${not ? 'does not give' : 'gives'} an error` }[n.name]
      const said = what && apiece(first!)
      return said && `${said} ${what}`
    }
    if (n.type !== 'pair' || !COMPARE[n.op] || not) return undefined
    const equality = n.op === '=' || n.op === '<>'
    // Excel orders text after every number, so "more than" would mislead. The two are never equal either.
    if (!equality && [n.a, n.b].some((side) => isWords(side) || givesText(side))) return undefined
    if ((givesText(n.a) && givesNumber(n.b)) || (givesNumber(n.a) && givesText(n.b))) return undefined
    const empty = (n: Node) => n.type === 'text' && !n.value
    if (empty(n.a) && empty(n.b)) return undefined
    const [x, y] = empty(n.a) ? [n.b, n.a] : [n.a, n.b]
    if ([x, y].some((side) => side.type === 'pair' && (side.op === '&' || COMPARE[side.op]))) return undefined
    // What a total or a count gives reads on well. The words of other functions could be taken for part of the test.
    const beside = (n: Node) => (n.type === 'call' && !AGGREGATES[n.name] ? apiece(n) : sum(n))
    const [a, b] = [beside(x), beside(y)]
    if (a === undefined || b === undefined) return undefined
    const compare = n.op === '=' ? 'is equal to' : n.op === '<>' ? 'is not equal to' : COMPARE[n.op]
    return `${a} ${empty(y) ? `${COMPARE[n.op]} blank` : `${compare} ${b}`}`
  }

  /** What a choice shows. Another choice in its place is said in brackets. */
  const shows = (n: Node) => (n.type === 'call' && n.name === 'IF' ? apiece(n) : sum(n))

  /** The sentences of a choice, and of the choices it goes on with. */
  function choice([condition, then, other]: Node[], start = 'If'): string | undefined {
    const when = condition && test(condition)
    const yes = then && shows(then)
    if (when === undefined || yes === undefined) return undefined
    const rest = other?.type === 'call' && other.name === 'IF' && other.args.length <= 3 ? choice(other.args, 'Otherwise, if') : undefined
    const no = rest === undefined ? (other ? shows(other) : 'FALSE') : undefined
    if (rest === undefined && no === undefined) return undefined
    return `${start} ${when}, it shows ${yes}. ${rest ?? `Otherwise it shows ${no}.`}`
  }

  /** How a number is rounded, as in "to 2 decimal places". */
  function places(f: string, second: Node | undefined): string | undefined {
    const n = second?.type === 'number' ? second.value : second?.type === 'minus' && second.of.type === 'number' ? -second.of.value : NaN
    if (!Number.isInteger(n) || Math.abs(n) > 15) return undefined
    const to = n > 0 ? `to ${n} decimal ${n === 1 ? 'place' : 'places'}` : n < 0 ? `to the nearest ${10 ** -n}` : 'to the nearest whole number'
    return to + (f === 'ROUNDUP' ? ', away from 0' : f === 'ROUNDDOWN' ? ', towards 0' : '')
  }
  const ROUNDS = ['ROUND', 'ROUNDUP', 'ROUNDDOWN']

  /** What a lookup looks for, where, and what it takes from there. */
  function lookup(f: string, args: Node[]): { wanted: string; list: string; shown: string; missing?: string; how: string } | undefined {
    const [first, second, third, fourth] = args
    if (f === 'XLOOKUP' && (args.length === 3 || args.length === 4) && lines(second!, third!) && sameWay(second!, third!)) {
      const wanted = value(first!)
      const missing = fourth && value(fourth)
      if (wanted === undefined || (fourth && missing === undefined)) return undefined
      return { wanted, list: cells((second as Node & { type: 'ref' }).area), shown: from(third!)!, ...(missing !== undefined && { missing }), how: 'the matching cell' }
    }
    // Only an exact match. The other kinds depend on the list being sorted.
    const exact = (n: Node | undefined) => (n?.type === 'number' && n.value === 0) || (n?.type === 'truth' && !n.value)
    // These are read as wildcards.
    const wild = (n: Node) => n.type === 'text' && /[*?~]/.test(n.value)
    if (f === 'INDEX' && args.length === 2 && second?.type === 'call' && second.name === 'MATCH' && second.args.length === 3) {
      const [item, range, type] = second.args
      const wanted = value(item!)
      if (wild(item!) || wanted === undefined || !exact(type) || !lines(range!, first!)) return undefined
      return { wanted, list: cells((range as Node & { type: 'ref' }).area), shown: from(first!)!, how: 'the cell at the same position' }
    }
    if (f === 'VLOOKUP' && args.length === 4 && second!.type === 'ref' && third!.type === 'number' && exact(fourth)) {
      const { area } = second!
      const wanted = value(first!)
      const col = area.c1 + third!.value - 1
      if (wild(first!) || wanted === undefined || !Number.isInteger(col) || col < area.c1 || col > area.c2) return undefined
      return { wanted, list: cells({ ...area, c2: area.c1 }), shown: name({ ...area, c1: col, c2: col }), how: 'the matching cell' }
    }
    return undefined
  }

  /** The cells of two blocks of one shape, each multiplied by its match. */
  function products(args: Node[]): [string, string] | undefined {
    const [a, b] = args
    return args.length === 2 && a!.type === 'ref' && b!.type === 'ref' && !isSingle(a!.area) && sameShape(a!.area, b!.area) ? [name(a!.area), name(b!.area)] : undefined
  }

  /** What a function gives, for within a sentence. */
  function given(f: string, args: Node[]): string | undefined {
    const [first, second, third] = args
    const total = AGGREGATES[f]
    if (total) {
      if (args.length > MAX_ITEMS) return undefined
      const items = all(args.map((n) => (n.type === 'ref' ? (args.length === 1 || isSingle(n.area) ? name(n.area) : cells(n.area)) : apiece(n))))
      return items?.length ? `${total[2]} ${args.length === 1 && first!.type === 'ref' && isWhole(first!.area) ? 'all of ' : ''}${list(items)}` : undefined
    }
    if (ROUNDS.includes(f) && args.length === 2) {
      const [said, to] = [apiece(first!), places(f, second)]
      return said !== undefined && to ? `${said} rounded ${to}` : undefined
    }
    if (f === 'ABS' && args.length === 1) return wrapped(first!, 'without a minus sign')
    if (f === 'TEXT' && args.length === 2) {
      const [said, format] = [apiece(first!), second!.type === 'text' && !second!.value ? undefined : value(second!)]
      return said && format && `${said} as text in the format ${second!.type === 'text' ? format : `given by ${format}`}`
    }
    if (f === 'UPPER' && args.length === 1) return wrapped(first!, 'in capitals')
    if (f === 'LOWER' && args.length === 1) return wrapped(first!, 'in small letters')
    if (f === 'TRIM' && args.length === 1) return wrapped(first!, 'without extra spaces')
    if ((f === 'LEFT' || f === 'RIGHT') && args.length === 2 && second!.type === 'number' && second!.value >= 1) {
      const said = inside(first!)
      return said && `the ${f === 'LEFT' ? 'first' : 'last'} ${second!.value === 1 ? 'character' : `${second!.value} characters`} of ${said}`
    }
    if (f === 'IF' && args.length <= 3) {
      const when = first && test(first)
      const [yes, no] = [second && shows(second), third ? shows(third) : 'FALSE']
      return when !== undefined && yes !== undefined && no !== undefined ? `${yes} if ${when}, otherwise ${no}` : undefined
    }
    if (f === 'IFERROR' && args.length === 2) {
      const [said, otherwise] = [sum(first!), sum(second!)]
      return said !== undefined && otherwise !== undefined ? `${said}, or ${otherwise} if that gives an error` : undefined
    }
    if (f === 'SUMPRODUCT') {
      const both = products(args)
      return both && `the total of each cell of ${both[0]} times the matching cell of ${both[1]}`
    }
    const sums = f === 'SUMIFS' ? added(first, args.slice(1)) : f === 'SUMIF' && (args.length === 2 || args.length === 3) ? added(third ?? first, [first!, second!]) : undefined
    if (sums) return `the total of ${sums.numbers} where ${sums.where}`
    if (f === 'COUNTIF' && args.length === 2) return counts(args)
    if (f === 'COUNTIFS') return args.length === 2 ? counts(args) : counts(args)?.replace(/^the places/, 'the number of places')
    if ((f === 'COUNT' || f === 'COUNTA') && args.length === 1 && first!.type === 'ref') {
      const range = `${isWhole(first!.area) ? 'all of ' : ''}${name(first!.area)}`
      return f === 'COUNT' ? `the count of numbers from ${range}` : `the count of cells from ${range} that are not empty`
    }
    const found = lookup(f, args)
    if (found) return `${found.how} from ${found.shown} for ${found.wanted} in ${found.list}${found.missing === undefined ? '' : `, or ${found.missing} if it is not there`}`
    return undefined
  }
  /** What another function works on. In which order the two work can matter. */
  function inside(n: Node) {
    const said = apiece(n)
    return said && n.type === 'call' && PLAIN.has(n.name) ? `(${said})` : said
  }
  function wrapped(n: Node, how: string) {
    const said = inside(n)
    return said && `${said} ${how}`
  }

  /** The sentence of a formula that is one function. */
  function call(f: string, args: Node[]): string | undefined {
    const [first, second, third] = args
    const aggregate = AGGREGATES[f]
    if (aggregate) {
      if (args.length === 1 && first!.type === 'ref') {
        const a = first!.area
        if (isWhole(a)) return `${aggregate[0]} all of ${name(a)}.`
        const count = (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1)
        return `${aggregate[0]} ${count} ${count === 1 ? 'cell' : 'cells'}: ${name(a)}.`
      }
      // Cells that are only named may be many. What is worked out on the way may not.
      if (args.length > MAX_ITEMS && args.some((n) => n.type !== 'ref' && n.type !== 'number')) return undefined
      const alone = args.length === 1
      const items = all(args.map((n) => (n.type === 'ref' ? (isSingle(n.area) ? name(n.area) : cells(n.area)) : alone && !isWords(n) ? sum(n) : apiece(n))))
      return items && `${aggregate[1]} ${list(items)}.`
    }
    if (ROUNDS.includes(f) && args.length === 2) {
      const said = isWords(first!) ? undefined : first!.type === 'call' && AGGREGATES[first!.name] ? sum(first!) : apiece(first!)
      const to = places(f, second)
      return said !== undefined && to ? `Rounds ${said} ${to}.` : undefined
    }
    if (f === 'IF' && args.length <= 3) return choice(args)
    if (f === 'IFERROR' && args.length === 2) {
      const [said, otherwise] = [sentence(first!), sum(second!)]
      return said !== undefined && otherwise !== undefined ? `${said} If ${first!.type === 'call' && first!.name === 'IF' ? 'any of this' : 'that'} gives an error, it shows ${otherwise}.` : undefined
    }
    if (f === 'SUMPRODUCT') {
      const both = products(args)
      return both && `Multiplies each cell of ${both[0]} by the matching cell of ${both[1]}, and adds up the answers.`
    }
    // A range of another shape for the numbers is stretched by Excel, so it is not the cells that are added.
    const sums = f === 'SUMIFS' ? added(first, args.slice(1)) : f === 'SUMIF' && (args.length === 2 || args.length === 3) ? added(third ?? first, [first!, second!]) : undefined
    if (sums) return `Adds up ${sums.numbers}, counting only those where ${sums.where}.`
    if (f === 'COUNTIFS' || (f === 'COUNTIF' && args.length === 2)) {
      const said = counts(args)
      return said && `Counts ${said}.`
    }
    if ((f === 'COUNTA' || f === 'COUNT') && args.length === 1 && first!.type === 'ref') {
      const a = first!.area
      const range = `${isWhole(a) ? 'all of ' : ''}${name(a)}`
      // COUNTA counts a formula that shows nothing, so "filled" would mislead.
      return f === 'COUNT' ? `Counts the numbers from ${range}.` : `Counts the cells from ${range} that are not empty.`
    }
    const found = lookup(f, args)
    if (found) return `Finds ${found.wanted} in ${found.list} and shows ${found.how} from ${found.shown}${found.missing === undefined ? '' : `, or ${found.missing} if it is not there`}.`
    if (f === 'NPV' && args.length >= 2) {
      const rate = first!.type === 'number' ? `${Number((first!.value * 100).toPrecision(12))}%` : first!.type === 'ref' ? value(first!) : undefined
      const amounts = args.slice(1)
      const items = all(amounts.map((n) => (n.type === 'ref' ? (isSingle(n.area) ? name(n.area) : `the amounts from ${name(n.area)}`) : n.type === 'number' ? String(n.value) : undefined)))
      if (rate === undefined || !items) return undefined
      const one = amounts.length === 1 && amounts[0]!.type === 'ref' && isSingle(amounts[0]!.area)
      return `Works out what ${list(items)} ${one ? 'is' : 'are'} worth today, using ${rate} as the rate for each period.`
    }
    // The second argument of IRR is only a first guess, and does not change what is worked out.
    if (f === 'IRR' && first?.type === 'ref' && !isSingle(first.area) && args.length <= 2 && (!second || second.type === 'number'))
      return `Works out the rate of return for each period from the amounts from ${name(first.area)}.`
    const said = given(f, args)
    return said && `Shows ${said}.`
  }

  function sentence(tree: Node): string | undefined {
    if (tree.type === 'call') return call(tree.name, tree.args)
    if (tree.type === 'ref') {
      const said = value(tree)
      return said === undefined ? undefined : `Shows the same value as ${said}.`
    }
    if (tree.type === 'number' || tree.type === 'text' || tree.type === 'truth') return undefined
    if (tree.type === 'pair' && tree.op === '&') {
      const parts = joined(tree)
      return parts && (parts.length > 1 ? `Joins ${list(parts)} into one text.` : `Shows ${parts[0]} as text.`)
    }
    const said = sum(tree)
    return said === undefined ? undefined : `Works out ${said}.`
  }
  const said = sentence(tree)
  return said !== undefined && said.length <= MAX_SENTENCE ? said : undefined
}

export const sheetPrefix = (name: string) => `${/^[\p{L}_][\p{L}\p{M}\p{N}_\u200c\u200d]*$/u.test(name) ? name : `'${name.replaceAll("'", "''")}'`}!`

/** The rows of a sheet, each from left to right. */
export function rowsOf(book: RawBook, sheet: string): Index['rows'] | undefined {
  const found = book.sheets.find((s) => s.name === sheet)
  return found && indexFor(found, book.date1904).rows
}

export function cellOf(book: RawBook, r: CellRef): RawCell | undefined {
  const rows = rowsOf(book, r.sheet)
  return rows && cellAt(rows, r.row, r.col)
}

const nameMaps = new WeakMap<RawBook, Map<string, RawBook['names'][number]>>()
const nameKey = (sheet: string | undefined, name: string) => JSON.stringify([sheet ?? '', name.toLowerCase()])

/** The one cell a defined name stands for, seen from the sheet of `r`. */
function namedCell(book: RawBook, r: CellRef, name: string) {
  let names = nameMaps.get(book)
  if (!names) nameMaps.set(book, (names = new Map(book.names.map((n) => [nameKey(n.sheet, n.name), n]))))
  const found = names.get(nameKey(r.sheet, name)) ?? names.get(nameKey(undefined, name))
  if (!found || !REFERENCE.test(found.ref)) return undefined
  const areas = listRefs(name, r.sheet, book, r)
  return areas.length === 1 && isSingle(areas[0]!) ? areas[0] : undefined
}

/**
 * The formula of a cell as a tree. None for an array formula, which works on whole blocks, or outside what `parse` knows.
 * With `names`, a name that means one cell is that cell. A sentence does not use it, as the name would go unsaid.
 */
export function treeOf(book: RawBook, r: CellRef, cell: RawCell | undefined, names = false): Node | undefined {
  if (!cell?.formula || cell.arrayRef || cell.formula.length > MAX_EXPLAINED) return undefined
  const resolve = (ref: string) => {
    // YTD2024 looks like a cell but lies beyond the grid, so it is a name, and what it calculates would go unsaid.
    if (!parseArea(r.sheet, ref.slice(ref.lastIndexOf('!') + 1))) return names ? namedCell(book, r, ref) : undefined
    const areas = listRefs(ref, r.sheet, book, r)
    return areas.length === 1 ? areas[0] : undefined
  }
  return parse(cell.formula, resolve, names)
}

/** A sum of more cells and ranges than this is told by how many cells it adds up, not by their names. */
const MAX_NAMED = 5

/** The cells and ranges of a formula that is nothing but a SUM of them, as written. A range over sheets has one area on each. */
function summed(book: RawBook, r: CellRef, { formula, arrayRef }: RawCell): Area[][] | undefined {
  const inside = arrayRef === undefined ? /^\s*SUM\((.*)\)\s*$/is.exec(formula!)?.[1] : undefined
  if (inside === undefined) return undefined
  const next = new RegExp(String.raw`\s*(${ADDRESS})\s*(,|$)`, 'uy')
  const places: Area[][] = []
  let comma = ','
  while (comma) {
    const match = next.exec(inside)
    if (!match) return undefined
    const [, address, sign] = match as unknown as [string, string, string]
    // YTD2024 looks like a cell but lies beyond the grid, so it is a name.
    const areas = parseArea(r.sheet, address.slice(address.lastIndexOf('!') + 1)) ? listRefs(address, r.sheet, book, r) : []
    if (!areas.length) return undefined
    places.push(areas)
    comma = sign
  }
  return places
}

const sizeOf = (a: Area) => (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1)
const cellsIn = (areas: Area[]) => areas.reduce((n, a) => n + sizeOf(a), 0)
const overlap = (a: Area, b: Area) => a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1

/** What is left of `a` outside `b`, in up to four blocks. */
function without(a: Area, b: Area): Area[] {
  if (!overlap(a, b)) return [a]
  const [r1, r2] = [Math.max(a.r1, b.r1), Math.min(a.r2, b.r2)]
  return [
    ...(a.r1 < r1 ? [{ ...a, r2: r1 - 1 }] : []),
    ...(a.r2 > r2 ? [{ ...a, r1: r2 + 1 }] : []),
    ...(a.c1 < b.c1 ? [{ ...a, r1, r2, c2: b.c1 - 1 }] : []),
    ...(a.c2 > b.c2 ? [{ ...a, r1, r2, c1: b.c2 + 1 }] : []),
  ]
}

/** The same cells in blocks that do not overlap, so that each is counted once. */
function apart(areas: Area[]): Area[] {
  const sheets = new Map<string, Area[]>()
  for (const area of areas) {
    const done = sheets.get(area.sheet) ?? []
    let rest = [area]
    for (const other of done) if (rest.some((a) => overlap(a, other))) rest = rest.flatMap((a) => without(a, other))
    done.push(...rest)
    sheets.set(area.sheet, done)
  }
  return [...sheets.values()].flat()
}

/** How many cells of an area are empty, and how many hold something else that a sum does not add. It does add an error. */
function addsNothing(book: RawBook, a: Area) {
  const rows = rowsOf(book, a.sheet)!
  let filled = 0
  let other = 0
  const count = (row: RawCell[] = []) => {
    for (const c of row) {
      if (c.col < a.c1 || c.col > a.c2 || !(isFilled(c) || isResult(c))) continue
      filled++
      // A formula without a stored result may hold a number.
      if (typeof c.value !== 'number' && c.value !== undefined && !(c.value && typeof c.value === 'object')) other++
    }
  }
  if (a.r2 - a.r1 < rows.size) for (let row = a.r1; row <= a.r2; row++) count(rows.get(row))
  else for (const [row, cells] of rows) if (row >= a.r1 && row <= a.r2) count(cells)
  return { empty: sizeOf(a) - filled, other }
}

/** Added to a sentence about these blocks. A big book does not keep all its cells, so it cannot tell. */
function nothingWords(book: RawBook, areas: Area[]) {
  if (book.big || areas.some(isWhole)) return ''
  let [empty, other] = [0, 0]
  for (const area of areas) {
    const found = addsNothing(book, area)
    empty += found.empty
    other += found.other
  }
  const nothing = empty + other
  if (!nothing) return ''
  const cells = cellsIn(areas)
  const one = nothing === 1
  const who = nothing < cells ? `${nothing.toLocaleString('en')} of them` : cells === 1 ? 'It' : 'All of them'
  const single = who === 'It' || (one && nothing < cells)
  if (!other) return ` ${who} ${single ? 'is' : 'are'} empty.`
  return ` ${who} ${single ? 'holds' : 'hold'} no number, so ${single ? 'it adds' : 'they add'} nothing.`
}

/** A sum told by the cells it names. `pieces` are the same cells, each once. */
function sumWords(areas: Area[], pieces: Area[], home: string) {
  const first = areas[0]!
  const sheets = new Set(areas.map((a) => a.sheet)).size
  const on = sheets > 1 ? ` on ${sheets.toLocaleString('en')} sheets` : first.sheet === home ? '' : ` on sheet ${sheetTitle(first.sheet)}`
  if (areas.some(isWhole)) return `Adds up whole columns or rows${areas.every(isWhole) ? '' : ' and other cells'}${on}.`
  const cells = cellsIn(pieces)
  // Where a cell is named twice, the number of places would say little.
  const within = sheets > 1 ? '' : areas.length === 1 ? ` in ${areaAddress(first)}` : cells < cellsIn(areas) ? '' : ` in ${areas.length.toLocaleString('en')} places`
  return `Adds up ${cells.toLocaleString('en')} ${cells === 1 ? 'cell' : 'cells'}${within}${on}.`
}

/** The sentence of a formula. A plain sum always has one, however long it is. */
function sentenceOf(book: RawBook, r: CellRef, cell: RawCell, name: (a: Area) => string): string | null {
  const tree = treeOf(book, r, cell)
  const said = tree && describe(tree, name)
  const places = summed(book, r, cell)
  if (!places) return said ?? null
  const areas = places.flat()
  const [first] = areas as [Area]
  const block = areas.length === 1 && !isWhole(first) && first.r1 !== first.r2 && first.c1 !== first.c2
  const pieces = apart(areas)
  const again = cellsIn(pieces) < cellsIn(areas) ? ' Some are named more than once, so they are added more than once.' : ''
  if (!said || block || places.length > MAX_NAMED) return sumWords(areas, pieces, r.sheet) + again + nothingWords(book, pieces)
  // The sentence for one range counts its cells too.
  return said + again + (areas.length === 1 ? nothingWords(book, pieces) : '')
}

/** `parts` are the cells and blocks the formula uses directly. A block has no single value, so its value is null. */
export function explain(book: RawBook, r: CellRef, corrections: Record<string, string>): { sentence: string | null; parts: Part[] } {
  const sheet = book.sheets.find((s) => s.name === r.sheet)
  const rows = sheet && indexFor(sheet, book.date1904).rows
  const cell = rows && cellAt(rows, r.row, r.col)
  if (!cell?.formula) return { sentence: null, parts: [] }
  const said = new Map<string, string>()
  const shared = new Set<string>()
  const parts = new Map<string, Part>()
  for (const a of listRefs(cell.formula, r.sheet, book, r)) {
    const ref = (a.sheet === r.sheet ? '' : sheetPrefix(a.sheet)) + areaAddress(a)
    const target = book.sheets.find((s) => s.name === a.sheet)!
    const used = isSingle(a) ? cellAt(indexFor(target, book.date1904).rows, a.r1, a.c1) : undefined
    const called = areaName(book, a, r.sheet, corrections)
    if ((said.get(called) ?? ref) !== ref) shared.add(called)
    said.set(called, ref)
    // `ref` already says which sheet it is.
    parts.set(ref, { label: areaName(book, a, a.sheet, corrections), ref, area: a, value: used?.value ?? null, ...(used?.numFmt !== undefined && { numFmt: used.numFmt }), ...(used?.formula !== undefined && used.value === undefined && { noResult: true }) })
  }
  const name = (a: Area) => {
    const called = areaName(book, a, r.sheet, corrections)
    return shared.has(called) ? `${called} (${areaAddress(a)})` : called
  }
  return { sentence: sentenceOf(book, r, cell, name), parts: [...parts.values()] }
}
