// Things in a workbook that may be worth a second look. When in doubt it says nothing.
import { type Graph, isResult } from '../engine/graph'
import { type Area, listFunctions, listRefs, picks, picksCells, toPattern } from '../package/refs'
import { type CellRef, type Check, type RawBook, type RawCell, type RawSheet, sheetTitle, type Trust } from '../types'
import { linkName } from './format'
import { cellOf, labelFor } from './labels'

type Kind = 'error' | 'typed-over' | 'external' | 'hidden' | 'unmatched' | 'alone'
/** A check, with all the cells it is about. `sheet` is set when it is about a sheet as a whole. */
type Thing = Omit<Check, 'kind' | 'refs' | 'sheets'> & { kind: Kind; refs: CellRef[]; sheet?: string }

const MAX_REFS = 100
const MAX_NAMES = 5
/** Fewer matching formulas around a typed number can be chance. */
const MIN_FORMULAS = 6

/**
 * The id is made of where the check is, not of its words, so that it is the same at the next opening. `sheet` stands for
 * the place where a big book kept none of the cells. `partly`: there can be cells below the rows that were kept.
 */
const thing = (kind: Kind, refs: CellRef[], title: string, why: string, act: string, partly = false, sheet?: string): Thing => {
  const first = refs[0]
  const place = first ? [first.sheet, first.row, first.col] : sheet === undefined ? [] : [sheet]
  const some = refs.length > MAX_REFS ? 'first' : partly && first ? 'rows' : undefined
  return { id: JSON.stringify([kind, ...place]), kind, refs: refs.slice(0, MAX_REFS), title, why, act, ...(some && { some }), ...(!refs.length && sheet !== undefined && { sheet }) }
}
const refTo = (sheet: RawSheet, { row, col }: RawCell): CellRef => ({ sheet: sheet.name, row, col })
const isTyped = (cell: RawCell) => typeof cell.value === 'number' && !isResult(cell)
const cellsText = (n: number) => `${n} ${n === 1 ? 'cell' : 'cells'}`

function listed(names: string[]) {
  if (names.length > MAX_NAMES) return `${names.slice(0, MAX_NAMES).join(', ')} and ${names.length - MAX_NAMES} more`
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!
}

/** A Map, because the code is text from the file, which can be a word such as `constructor`. */
const WHY = new Map([
  ['#DIV/0!', 'The formula divides by zero or by an empty cell.'],
  ['#REF!', 'The formula points to a cell that no longer exists.'],
  ['#NAME?', 'The formula uses a name Excel does not know.'],
  ['#VALUE!', 'The formula got a kind of value it cannot use, such as text in place of a number.'],
  ['#N/A', 'Usually a lookup that did not find what it looked for.'],
  ['#NUM!', 'The formula got a number it cannot use, or has no answer.'],
  ['#NULL!', 'The formula joins two blocks that do not overlap.'],
])

/** Whether some formula, also of a name or a list of choices, finds the cells it reads while calculating, so that no reference shows them. A big book has no graph, but an example of each kind of formula. */
export function looksUpCells(book: RawBook, graph: Graph | undefined) {
  if (book.rulesPick || book.names.some(({ ref, sheet = '' }) => picksCells(ref, sheet, book))) return true
  return book.sheets.some((sheet) =>
    graph
      ? sheet.cells.some((c) => c.formula !== undefined && picks(graph.functions(refTo(sheet, c))))
      : sheet.columns.some((c) => c.formulas.some(({ example }) => example !== '' && picks(listFunctions(example, sheet.name, book).functions))),
  )
}

/**
 * The sheets that something other than a formula links to another one, such as a chart or a list of choices: the one it
 * is on, and the one it reads. Also those where such a link may not have been found.
 */
export const namedSheets = (book: RawBook) =>
  new Set([
    ...(book.missedLinks ?? []),
    ...book.otherRefs.flatMap(({ ref, from }) => {
      const to = sheetOf(ref)
      return from === undefined ? [to] : from === to ? [] : [from, to]
    }),
  ])

/** The cells that something other than a formula reads, such as a chart, a list of choices or a name. */
export const otherAreas = (book: RawBook): Area[] => [...book.otherRefs.flatMap(({ ref }) => listRefs(ref, '', book)), ...book.names.flatMap(({ ref, sheet = '' }) => listRefs(ref, sheet, book))]

const USED = 'Other cells use it, so see what depends on it.'
const UNUSED = 'No other cell uses it, so no result is affected.'

/** What to say of one cell of a check, where the check itself may speak of several. `unseen`: some links cannot be seen. */
export function wordsOfOne(book: RawBook, { kind, why, act }: Thing, ref: CellRef, graph: Graph | undefined, unseen: boolean): { why: string; act: string } {
  if (kind === 'error') {
    const value = cellOf(book, ref)?.value
    const code = value && typeof value === 'object' ? value.error : ''
    return { why: WHY.get(code) ?? 'Excel could not work this cell out.', act: !graph || book.big ? 'See what it uses.' : graph.isRead(ref) ? USED : unseen ? 'See what it uses.' : UNUSED }
  }
  if (kind === 'unmatched') return { why: 'We worked it out ourselves and could not get the same result. You see the one from Excel.', act }
  if (kind === 'external') return { why: 'It uses another file. If that file changes or moves, this number can be out of date.', act: 'Ask for the other file, or check that the number is current.' }
  return { why, act }
}

/** What to do about error cells. Whether one is used is only said when all the formulas are there to tell. */
function errorAct(book: RawBook, graph: Graph | undefined, count: number, ref: CellRef | undefined) {
  if (count === 1 && ref && graph && !book.big) {
    if (graph.isRead(ref)) return USED
    if (!looksUpCells(book, graph)) return UNUSED
  }
  return 'Open the first one and see what it uses.'
}

function errors(book: RawBook, graph: Graph | undefined): Thing[] {
  return book.sheets.flatMap((sheet) => {
    const refs: CellRef[] = []
    const times = new Map<string, number>()
    for (const cell of sheet.cells) {
      const { value } = cell
      if (value === null || typeof value !== 'object') continue
      refs.push(refTo(sheet, cell))
      times.set(value.error, (times.get(value.error) ?? 0) + 1)
    }
    const count = book.big ? sheet.columns.reduce((n, c) => n + c.errors, 0) : refs.length
    if (!count) return []
    const [first, second] = [...times].sort((a, b) => b[1] - a[1])
    // A big book keeps only some cells, so the errors seen need not be the common ones.
    const all = count === refs.length
    const shown = !first ? 'an error' : all && !second ? `the error ${first[0]}` : all && second && first[1] > second[1] ? `an error, most often ${first[0]}` : `an error, such as ${first[0]}`
    const why = (all && first && !second && WHY.get(first[0])) || 'Excel could not work these cells out.'
    return [thing('error', refs, `${cellsText(count)} on sheet ${sheetTitle(sheet.name)} ${count === 1 ? 'shows' : 'show'} ${shown}`, why, errorAct(book, graph, count, refs[0]), !all, sheet.name)]
  })
}

function unmatched(book: RawBook, trust: Map<string, Trust>): Thing[] {
  const found = new Map<string, CellRef[]>(book.sheets.map((s) => [s.name, []]))
  for (const [name, state] of trust) {
    if (state !== 'mismatch') continue
    const [sheet, row, col] = JSON.parse(name) as [string, number, number]
    found.get(sheet)?.push({ sheet, row, col })
  }
  return [...found].flatMap(([sheet, refs]) => {
    const n = refs.length
    if (!n) return []
    const why =
      n === 1
        ? 'We worked it out ourselves and could not get the same result. You see the one from Excel.'
        : 'We worked them out ourselves and could not get the same results. You see the ones from Excel.'
    const act = 'Open the file in Excel and press Ctrl+Alt+F9 to work it out again. If the number stays the same, it is up to date.'
    return [thing('unmatched', refs, `We could not confirm ${n} ${n === 1 ? 'result' : 'results'} on sheet ${sheetTitle(sheet)}`, why, act)]
  })
}

type Rows = Map<number, RawCell>
const cellKey = (row: number, col: number) => row * 16384 + col
const at = (rows: Rows, row: number, col: number) => rows.get(cellKey(row, col))

/** A typed number with the same formula on both sides of it, above and below or left and right. */
function typedOver(book: RawBook, corrections: Record<string, string>): Thing[] {
  return book.sheets.flatMap((sheet) => {
    const cells: Rows = new Map(sheet.cells.map((c) => [cellKey(c.row, c.col), c]))
    const patterns = new Map<RawCell, string>()
    function pattern(cell: RawCell | undefined) {
      if (cell?.formula === undefined || cell.arrayRef !== undefined) return undefined
      let found = patterns.get(cell)
      if (found === undefined) patterns.set(cell, (found = toPattern(cell.formula, cell.row, cell.col)))
      return found
    }
    function between({ row, col }: RawCell, down: number, right: number) {
      const own = pattern(at(cells, row - down, col - right))
      if (own === undefined || pattern(at(cells, row + down, col + right)) !== own) return false
      let count = 0
      for (const way of [-1, 1])
        for (let i = 1; count < MIN_FORMULAS && pattern(at(cells, row + way * i * down, col + way * i * right)) === own; i++) count++
      return count >= MIN_FORMULAS
    }
    const refs = sheet.cells.filter((c) => isTyped(c) && (between(c, 1, 0) || between(c, 0, 1))).map((c) => refTo(sheet, c))
    const n = refs.length
    if (!n) return []
    const text =
      n === 1
        ? `${labelFor(book, refs[0]!, corrections).text} on sheet ${sheetTitle(sheet.name)} is a typed number where the cells around it use a formula`
        : `${book.big ? 'At least ' : ''}${n} typed numbers on sheet ${sheetTitle(sheet.name)} sit where the cells around them use a formula`
    return [thing('typed-over', refs, text, 'The cells around it use a formula. A typed number stays the same when the others change.', 'Ask whether it was typed on purpose.', book.big)]
  })
}

// Text comes first so that nothing inside it counts. [0] is the workbook itself, and T[1] is a column of a table.
const OTHER_FILE = /"(?:[^"]|"")*"|('(?:[^']|'')*'!)|((?<![\p{L}\p{M}\p{N}_.\u200c\u200d\[\]\\])\[[1-9]\d*\][\p{L}\p{M}\p{N}_.\\:\u200c\u200d]*!)/gu

/** The numbers of the other files a formula reads, as in [2]Sheet1!A1. */
function otherFiles(formula: string): number[] {
  if (!formula.includes('[')) return []
  return [...formula.matchAll(OTHER_FILE)].flatMap(([, quoted, plain]) => {
    const found = /^'?\[([1-9]\d*)\]/.exec(plain ?? quoted ?? '')
    return found ? [Number(found[1])] : []
  })
}

/** Such as "another file: Prices.xlsx". */
function files(links: string[]) {
  // A link without a file of its own, such as to another program, has only the name of its part inside this one.
  const own = [...new Set(links.map(linkName).filter(Boolean))]
  return (links.length === 1 ? 'another file' : 'other files') + (own.length ? `: ${listed(own)}` : '')
}

const linkThing = (refs: CellRef[], title: string, partly: boolean) =>
  thing('external', refs, title, 'If the other file changes or moves, these numbers can be out of date.', 'Ask for the other file, or check that the numbers are current.', partly)

function external(book: RawBook): Thing[] {
  const links = book.externalLinks
  if (!links.length) return []
  const used = new Set<number>()
  const refs: CellRef[] = []
  for (const sheet of book.sheets)
    for (const cell of sheet.cells) {
      const numbers = cell.formula === undefined ? [] : otherFiles(cell.formula)
      if (!numbers.length) continue
      refs.push(refTo(sheet, cell))
      for (const n of numbers) used.add(n)
    }
  const n = refs.length
  if (!n) return [linkThing(refs, `This workbook links to ${files(links)}`, book.big)]
  const sheets = [...new Set(refs.map((r) => r.sheet))]
  // [n] in a formula is the nth link.
  const read = links.filter((_, i) => used.has(i + 1))
  const rest = links.filter((_, i) => !used.has(i + 1))
  const first = `${book.big ? 'At least ' : ''}${cellsText(n)} on ${sheets.length === 1 ? 'sheet' : 'sheets'} ${listed(sheets.map(sheetTitle))} ${n === 1 ? 'uses' : 'use'} ${files(read)}`
  return [linkThing(refs, rest.length ? `${first}. This workbook also links to ${files(rest)}` : first, book.big)]
}

function hidden(book: RawBook): Thing[] {
  const names = book.sheets.filter((s) => s.hidden).map((s) => s.name)
  if (!names.length) return []
  const title = names.length === 1 ? `The sheet ${sheetTitle(names[0]!)} is hidden` : `${names.length} sheets are hidden: ${listed(names.map(sheetTitle))}`
  const refs = names.map((sheet) => ({ sheet, row: 1, col: 1 }))
  const [why, act] =
    names.length === 1
      ? ['A hidden sheet can still pass numbers to the others.', 'Open it here to see what it holds.']
      : ['Hidden sheets can still pass numbers to the others.', 'Open them here to see what they hold.']
  return [{ ...thing('hidden', refs, title, why, act), sheet: names[0]! }]
}

/** The sheet of a full address such as `'Old prices'!$A$1:$B$2`. */
const sheetOf = (address: string) => address.slice(1, address.lastIndexOf("'!")).replaceAll("''", "'")

/** Sheets no formula links to another, in a workbook whose sheets are otherwise linked. */
function alone(book: RawBook, graph: Graph | undefined): Thing[] {
  // A big book does not keep every formula, and without the graph their functions are not known.
  if (book.big || !graph) return []
  const linked = new Set(book.sheets.flatMap((s) => (s.sheetLinks.length ? [s.name, ...s.sheetLinks.map((l) => l.to)] : [])))
  if (!linked.size) return []
  // A chart or a list of choices can use a sheet that no formula does.
  const named = namedSheets(book)
  const names = book.sheets.filter((s) => !linked.has(s.name) && !named.has(s.name) && s.cells.some((c) => typeof c.value === 'number')).map((s) => s.name)
  if (!names.length || looksUpCells(book, graph)) return []
  const title = names.length === 1 ? `The sheet ${sheetTitle(names[0]!)} is not linked to the others` : `${names.length} sheets are not linked to the others: ${listed(names.map(sheetTitle))}`
  const refs = names.map((sheet) => ({ sheet, row: 1, col: 1 }))
  const [why, act] =
    names.length === 1
      ? ['No formula connects it to another sheet, so changing it does not change a result elsewhere.', 'Ask whether it is still needed.']
      : ['No formula connects them to another sheet, so changing them does not change a result elsewhere.', 'Ask whether they are still needed.']
  return [{ ...thing('alone', refs, title, why, act), sheet: names[0]! }]
}

/** `graph` is left out where there is none to give, and then less is said. */
export function findThings(book: RawBook, trust: Map<string, Trust>, corrections: Record<string, string> = {}, graph?: Graph): Thing[] {
  return [...errors(book, graph), ...unmatched(book, trust), ...typedOver(book, corrections), ...external(book), ...hidden(book), ...alone(book, graph)]
}
