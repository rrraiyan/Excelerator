// Finds, shifts and resolves the cell references inside a formula.
import type { RawBook } from '../types'

export type Area = { sheet: string; r1: number; c1: number; r2: number; c2: number }

const MAX_ROW = 1048576
const MAX_COL = 16384
/** Longer than Excel ever writes. Finding references takes far longer in longer text. */
export const MAX_FORMULA = 16_384

// U+200C and U+200D join letters inside Bangla and other words.
const NAME = String.raw`[\p{L}_\\][\p{L}\p{M}\p{N}\u200c\u200d_.?\\]*`
const PLAIN_SHEET = String.raw`[\p{L}\p{N}_\\][\p{L}\p{M}\p{N}\u200c\u200d_.\\]*`
const PREFIX = String.raw`(?:'(?:[^']|'')+'|(?:\[[^\[\]]+\])?${PLAIN_SHEET}(?::${PLAIN_SHEET})?|\[\d+\])!`
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}`
const AREA = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?[1-9]\d{0,6}:\$?[1-9]\d{0,6}`
const COLUMNS = String.raw`\[(?:[^\[\]']|'.|\[(?:[^\[\]']|'.)*\])*\]`
/** A cell or a range as a formula writes it, with its sheet. */
export const ADDRESS = String.raw`(?:${PREFIX})?(?:${AREA})`
const END = String.raw`(?![\p{L}\p{M}\p{N}\u200c\u200d_.?\\(\[!])`
// Text and errors come first so that nothing inside them is read as a cell. `#REF!A1` is what remains of a deleted sheet.
const TOKEN = new RegExp(
  String.raw`"(?:[^"]|"")*"|(?:${PREFIX})?#(?:REF!(?:(?:${AREA})${END}|${NAME})?|[A-Z][A-Z0-9_\/]*[!?]?)|(?<prefix>${PREFIX})?(?:(?<area>${AREA})${END}|(?<name>${NAME})(?<columns>${COLUMNS})?)|\d+\.?\d*(?:[Ee][+-]?\d+)?`,
  'gu',
)

/** `row` or `col` is 0 when the reference is a whole column or row. */
type Corner = { row: number; col: number; fixedRow: boolean; fixedCol: boolean }

export const columnNumber = (letters: string) => [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

export function columnLetters(col: number) {
  let letters = ''
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters
  return letters
}

function corner(text: string): Corner {
  // By hand, because big workbooks need this millions of times. TOKEN has already checked the shape.
  const c: Corner = { row: 0, col: 0, fixedRow: false, fixedCol: false }
  let fixed = false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 36) fixed = true
    else if (code >= 65) {
      if (!c.col) [c.fixedCol, fixed] = [fixed, false]
      c.col = c.col * 26 + (code & 31)
    } else {
      if (!c.row) [c.fixedRow, fixed] = [fixed, false]
      c.row = c.row * 10 + code - 48
    }
  }
  return c
}

/** The corners of an area, or undefined when it lies outside Excel's grid and so must be a name. */
function corners(area: string): Corner[] | undefined {
  const list = area.split(':').map(corner)
  return list.every((c) => c.row <= MAX_ROW && c.col <= MAX_COL) ? list : undefined
}

function rewrite(f: string, area: (corners: Corner[]) => string) {
  if (f.length > MAX_FORMULA) return f
  return f.replace(TOKEN, (match: string, prefix: string | undefined, found: string | undefined) => {
    const list = found && corners(found)
    return list ? (prefix ?? '') + area(list) : match
  })
}

const around = (n: number, max: number) => ((((n - 1) % max) + max) % max) + 1

/** With `wrap`, a reference that leaves one edge of the sheet comes back at the other, as Excel does for names. */
export function shiftFormula(f: string, dRow: number, dCol: number, wrap = false): string {
  return rewrite(f, (list) => {
    const parts = list.map((c) => {
      let row = c.row && !c.fixedRow ? c.row + dRow : c.row
      let col = c.col && !c.fixedCol ? c.col + dCol : c.col
      if (wrap) [row, col] = [row && around(row, MAX_ROW), col && around(col, MAX_COL)]
      if ((c.row && (row < 1 || row > MAX_ROW)) || (c.col && (col < 1 || col > MAX_COL))) return undefined
      return (c.col ? (c.fixedCol ? '$' : '') + columnLetters(col) : '') + (c.row ? (c.fixedRow ? '$' : '') + row : '')
    })
    return parts.includes(undefined) ? '#REF!' : parts.join(':')
  })
}

/** The same text for formulas copied down or across. For comparing, not for showing. */
export function toPattern(f: string, row: number, col: number): string {
  const axis = (letter: string, value: number, fixed: boolean, from: number) => (value ? letter + (fixed ? value : `[${value - from}]`) : '')
  return rewrite(f, (list) => list.map((c) => axis('R', c.row, c.fixedRow, row) + axis('C', c.col, c.fixedCol, col)).join(':'))
}

export function parseArea(sheet: string, area: string): Area | undefined {
  const list = corners(area.replaceAll('$', ''))
  if (!list) return undefined
  const [a, b = a] = list as [Corner, Corner?]
  const rows = a.row ? [a.row, b.row] : [1, MAX_ROW]
  const cols = a.col ? [a.col, b.col] : [1, MAX_COL]
  return { sheet, r1: Math.min(...rows), c1: Math.min(...cols), r2: Math.max(...rows), c2: Math.max(...cols) }
}

type Table = RawBook['sheets'][number]['tables'][number] & { sheet: string }
type Lookup = {
  sheets: Map<string, number>
  names: Map<string, { ref: string; sheet?: string }>
  tables: Map<string, Table>
}
const lookups = new WeakMap<RawBook, Lookup>()
const fold = (s: string) => s.toLowerCase()

/** Built once per book, so names, sheets and tables must be in place before the first call. */
function lookupFor(book: RawBook): Lookup {
  let lookup = lookups.get(book)
  if (!lookup) {
    lookup = {
      sheets: new Map(book.sheets.map((s, i) => [fold(s.name), i])),
      names: new Map(book.names.map((n) => [JSON.stringify([n.sheet ? fold(n.sheet) : '', fold(n.name)]), n])),
      tables: new Map(book.sheets.flatMap((s) => s.tables.map((t) => [fold(t.name), { ...t, sheet: s.name }] as const))),
    }
    lookups.set(book, lookup)
  }
  return lookup
}

/** Sheets a prefix such as `'Q1 2024'!` or `Jan:Mar!` points at. `''` is the workbook itself. Empty for other workbooks and missing sheets. */
function sheetsFor(prefix: string, book: RawBook, { sheets }: Lookup): string[] {
  let name = prefix.slice(0, -1)
  if (name.startsWith("'")) name = name.slice(1, -1).replaceAll("''", "'")
  // [0] is how a file writes "this workbook".
  name = name.replace(/^\[0\]/, '')
  if (!name) return ['']
  const one = sheets.get(fold(name))
  if (one !== undefined) return [book.sheets[one]!.name]
  const ends = name.split(':').map((n) => sheets.get(fold(n)))
  if (ends.length !== 2 || ends[0] === undefined || ends[1] === undefined) return []
  return book.sheets.slice(Math.min(ends[0], ends[1]), Math.max(ends[0], ends[1]) + 1).map((s) => s.name)
}

/** The cells a table reference means. `row` is where the formula stands, for [#This Row]. */
function tableArea(table: Table, columns: string | undefined, row: number | undefined): Area | undefined {
  const area = parseArea(table.sheet, table.ref)
  if (!area) return undefined
  let inside = columns?.slice(1, -1) ?? ''
  const parts = new Set<string>()
  if (inside.startsWith('@')) {
    parts.add('#this row')
    inside = inside.slice(1)
  }
  const list = [...inside.matchAll(/\[((?:[^\[\]']|'.)*)\]/g)].map((m) => m[1]!)
  const wanted: string[] = []
  for (const item of list.length ? list : inside ? [inside] : [])
    if (item.startsWith('#')) parts.add(fold(item))
    else wanted.push(fold(item.replace(/'(.)/g, '$1')))

  const data = { r1: area.r1 + table.headerRows, r2: area.r2 - table.totalsRows }
  const rows = {
    '#all': area,
    '#headers': { r1: area.r1, r2: data.r1 - 1 },
    '#data': data,
    '#totals': { r1: data.r2 + 1, r2: area.r2 },
    '#this row': row !== undefined && row >= data.r1 && row <= data.r2 ? { r1: row, r2: row } : data,
  }
  const chosen = (parts.size ? [...parts] : ['#data']).map((p) => rows[p as keyof typeof rows]).filter((r) => r && r.r1 <= r.r2)
  const found = wanted.map((w) => table.columns.findIndex((c) => fold(c) === w)).filter((i) => i >= 0)
  if (!chosen.length || (wanted.length && !found.length)) return undefined
  const cols = found.length ? { c1: area.c1 + Math.min(...found), c2: area.c1 + Math.max(...found) } : { c1: area.c1, c2: area.c2 }
  return { sheet: area.sheet, r1: Math.min(...chosen.map((r) => r.r1)), r2: Math.max(...chosen.map((r) => r.r2)), ...cols }
}

/** The formula with its table references written as plain ranges. `row` is where it stands; without it, what depends on the row stays. */
export function withoutTables(f: string, sheet: string, book: RawBook, row?: number): string {
  const { tables } = lookupFor(book)
  return f.replace(TOKEN, (match: string, ...rest: unknown[]) => {
    const { prefix, name, columns } = rest.at(-1) as Record<string, string | undefined>
    const table = name && !prefix && columns && tables.get(fold(name))
    if (!table || (row === undefined && /@|#This Row/i.test(columns))) return match
    const area = tableArea(table, columns, row)
    if (!area) return match
    const home = area.sheet === sheet ? '' : `'${area.sheet.replaceAll("'", "''")}'!`
    return `${home}$${columnLetters(area.c1)}$${area.r1}:$${columnLetters(area.c2)}$${area.r2}`
  })
}

/** The smallest block around these areas, for each sheet. */
function enclose(areas: Area[]): Area[] {
  const blocks = new Map<string, Area>()
  for (const a of areas) {
    const b = blocks.get(a.sheet)
    blocks.set(a.sheet, b ? { sheet: a.sheet, r1: Math.min(a.r1, b.r1), c1: Math.min(a.c1, b.c1), r2: Math.max(a.r2, b.r2), c2: Math.max(a.c2, b.c2) } : a)
  }
  return [...blocks.values()]
}

type Token = { start: number; end: number; areas: Area[]; call: string }
const UNMARKED = ' without _xlfn'
/** Whether listFunctions found a function that Excel turns into #NAME? because its mark is missing. */
export const breaksInExcel = (functions: Set<string> | undefined) => [...(functions ?? [])].some((name) => name.endsWith(UNMARKED))

/** Functions that Excel only accepts with an `_xlfn.` mark in the file. It turns them into #NAME? when it recalculates. */
const MARKED = new Set(`
  ACOT ACOTH AGGREGATE ANCHORARRAY ARABIC ARRAYTOTEXT BASE BETA.DIST BETA.INV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT
  BITXOR BYCOL BYROW CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CHOOSECOLS CHOOSEROWS COMBINA CONCAT
  CONFIDENCE.NORM CONFIDENCE.T COT COTH COVARIANCE.P COVARIANCE.S CSC CSCH DAYS DECIMAL DROP ERF.PRECISE ERFC.PRECISE EXPAND EXPON.DIST F.DIST F.DIST.RT
  F.INV F.INV.RT F.TEST FILTER FLOOR.MATH FLOOR.PRECISE FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST GAMMA.INV GAMMALN.PRECISE GAUSS HSTACK HYPGEOM.DIST
  IFNA IFS IMTAN ISFORMULA ISOWEEKNUM LAMBDA LET LOGNORM.DIST LOGNORM.INV MAKEARRAY MAP MAXIFS MINIFS MODE.MULT MODE.SNGL NEGBINOM.DIST NORM.DIST
  NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTRANK.EXC PERCENTRANK.INC PHI POISSON.DIST QUARTILE.EXC
  QUARTILE.INC RANK.AVG RANK.EQ REDUCE RRI SCAN SEC SEQUENCE SHEET SHEETS SKEW.P SORT SORTBY STDEV.P STDEV.S SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV
  T.INV.2T T.TEST TAKE TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TOCOL TOROW UNICHAR UNICODE UNIQUE VALUETOTEXT VAR.P VAR.S VSTACK WEIBULL.DIST WRAPCOLS
  WRAPROWS XLOOKUP XMATCH XOR Z.TEST SECH IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH REGEXEXTRACT GROUPBY PIVOTBY ISOMITTED SINGLE RANDARRAY
`.trim().split(/\s+/))
const plainName = (name: string) => name.toUpperCase().replace(/^(_XLFN\.|_XLWS\.|_XLUDF\.)+/, '')

/** `short`: may read past its result range, where the engine gives 0. `calculated`: how far is only known while calculating. */
type PastRange = { short: boolean; calculated: boolean }
/** Functions whose result is as long as the longest range given to them. */
const SAME_LENGTH = new Set(['SEARCH', 'FIND', 'EXACT', 'ISNUMBER', 'ISTEXT', 'ISERROR', 'ISBLANK', 'NOT', 'IF', 'IFERROR', 'LEFT', 'RIGHT', 'MID', 'LEN', 'TRIM', 'UPPER', 'LOWER', 'VALUE', 'TEXT', 'ABS', 'INT', 'ROUND', 'YEAR', 'MONTH', 'DAY', 'ROW', 'COLUMN'])

const STRETCHES = new Set(['SUMIF', 'AVERAGEIF', 'LOOKUP'])

/**
 * SUMIF(A1:A6,">0",B1) reads B1:B6: the third argument takes the size of the first. LOOKUP(6,Q1:Q6,A1:A2) reads on past
 * A2 when the match is further down. From a single cell Excel goes right instead, so both directions are counted.
 */
function stretched(formula: string, tokens: Token[], onLookup: (l: PastRange) => void): Area[] {
  return tokens.flatMap(({ call }, first) => {
    if (!STRETCHES.has(call)) return []
    const argument = () => ({ areas: [] as Area[], calculated: false, unknownLength: false, separators: 0 })
    const args = [argument()]
    let depth = 0
    for (let i = first; i < tokens.length; i++) {
      if (i > first && depth > 0) {
        args.at(-1)!.areas.push(...tokens[i]!.areas)
        if (tokens[i]!.call) args.at(-1)!.calculated = true
        if (tokens[i]!.call && !SAME_LENGTH.has(tokens[i]!.call)) args.at(-1)!.unknownLength = true
      }
      for (const c of formula.slice(tokens[i]!.end, tokens[i + 1]?.start)) {
        if (c === '(' || c === '{') depth++
        else if ((c === ')' || c === '}') && --depth === 0) i = tokens.length
        else if (c === ',' && depth === 1) args.push(argument())
        else if (c === ',' || c === ';') args.at(-1)!.separators++
        if (i === tokens.length) break
      }
    }
    const third = args[2]
    if (!third) return []
    const searched = args[call === 'LOOKUP' ? 1 : 0]!
    const range = enclose(searched.areas)
    if (call === 'LOOKUP') {
      const size = (areas: Area[]) => areas.map((a) => Math.max(a.r2 - a.r1, a.c2 - a.c1))
      const length = Math.max(searched.separators, ...size(range))
      onLookup({ short: third.calculated || searched.unknownLength || !(searched.areas.length || searched.separators) || Math.max(third.separators, ...size(third.areas)) < Math.max(searched.separators, ...size(searched.areas)), calculated: searched.calculated })
      return third.areas.filter((a) => third.calculated || Math.max(a.r2 - a.r1, a.c2 - a.c1) < length).flatMap((a) => [
        { ...a, r2: Math.min(MAX_ROW, (third.calculated ? a.r2 : a.r1) + length) },
        { ...a, c2: Math.min(MAX_COL, (third.calculated ? a.c2 : a.c1) + length) },
      ])
    }
    if (!range.length) return []
    const rows = Math.max(...range.map((a) => a.r2 - a.r1))
    const cols = Math.max(...range.map((a) => a.c2 - a.c1))
    // A calculated start can be any cell of the references inside it.
    return third.areas.map((a) => ({ ...a, r2: Math.min(MAX_ROW, (third.calculated ? a.r2 : a.r1) + rows), c2: Math.min(MAX_COL, (third.calculated ? a.c2 : a.c1) + cols) }))
  })
}

/** Every area a formula reads, following names. `at` is the formula's cell: some names and table references depend on it. */
export function listRefs(f: string, sheet: string, book: RawBook, at?: { row: number; col: number }, onLookup: (l: PastRange) => void = () => {}): Area[] {
  if (f.length > MAX_FORMULA) return []
  const lookup = lookupFor(book)
  const seen = new Set<unknown>()
  let calculatedEnd = false

  function resolve({ prefix, area, name = area, columns }: Record<string, string | undefined>, home: string): Area[] {
    if (!name) return []
    const targets = prefix ? sheetsFor(prefix, book, lookup) : [home]
    if (area && corners(area)) return targets.filter(Boolean).map((target) => parseArea(target, area)!)
    const table = lookup.tables.get(fold(name))
    if (table && (!prefix || prefix === '[0]!')) return [tableArea(table, columns, at?.row) ?? []].flat()
    return targets.flatMap((target) => {
      const defined = lookup.names.get(JSON.stringify([fold(target), fold(name)])) ?? lookup.names.get(JSON.stringify(['', fold(name)]))
      if (!defined || seen.has(defined)) return []
      seen.add(defined)
      // Names are stored as if they were used in A1.
      const areas = visit(at ? shiftFormula(defined.ref, at.row - 1, at.col - 1, true) : defined.ref, target)
      seen.delete(defined)
      return areas
    })
  }

  function visit(formula: string, home: string): Area[] {
    const found: Area[] = []
    const tokens: Token[] = []
    let previous: Area[] = []
    let end = 0
    for (const match of formula.matchAll(TOKEN)) {
      let areas = resolve(match.groups!, home)
      found.push(...areas)
      const gap = formula.slice(end, match.index)
      // A colon outside a token joins two references that are written apart, as in S!A1:S!A5 or A1:(A5).
      if (gap.includes(':')) {
        if (previous.length && areas.length && /^[\s()]*:[\s()]*$/.test(gap)) found.push(...(areas = enclose([...previous, ...areas])))
        else calculatedEnd = true
        // The bracket can close a function, as in INDEX(...):C6.
        if (/\)\s*:/.test(gap)) calculatedEnd = true
      }
      previous = areas
      end = match.index + match[0].length
      const { name } = match.groups!
      tokens.push({ start: match.index, end, areas, call: name && formula[end] === '(' ? plainName(name) : '' })
    }
    return [...found, ...stretched(formula, tokens, onLookup)]
  }

  const found = visit(f, sheet)
  // In A1:INDEX(...) the far end is one of the function's own references, so the block around all of them covers it.
  return calculatedEnd ? [...found, ...enclose(found)] : found
}

/**
 * Functions that can read cells their references do not show. A database function can apply a formula in its criteria
 * to whole rows, and ANCHORARRAY(D1), written D1# in Excel, is however many cells D1 fills.
 */
const MOVING = new Set(['INDIRECT', 'OFFSET', 'ANCHORARRAY', 'DAVERAGE', 'DCOUNT', 'DCOUNTA', 'DGET', 'DMAX', 'DMIN', 'DPRODUCT', 'DSTDEV', 'DSTDEVP', 'DSUM', 'DVAR', 'DVARP'])

/**
 * The functions a formula calls, following names, in capitals and without Excel's `_xlfn.` marks.
 * `moving` means that some of what it reads is only known while calculating, so listRefs cannot see it.
 */
export function listFunctions(f: string, sheet: string, book: RawBook): { functions: Set<string>; moving: boolean } {
  const lookup = lookupFor(book)
  const functions = new Set<string>()
  const seen = new Set<unknown>()
  let moving = false
  let calculatedName = false
  const visit = (formula: string, home: string, inName = false) => {
    for (const match of formula.matchAll(TOKEN)) {
      const { prefix, area, name, columns } = match.groups!
      const end = match.index + match[0].length
      if (area || !name) continue
      if (formula[end] === '(' && !columns) {
        // Names given by LET and LAMBDA are written with _xlpm.
        if (/^_xlpm\./i.test(name)) continue
        const plain = plainName(name)
        functions.add(plain)
        if (inName) calculatedName = true
        if (MARKED.has(name.toUpperCase())) functions.add(plain + UNMARKED)
        if (MOVING.has(plain)) moving = true
      }
      for (const target of prefix ? sheetsFor(prefix, book, lookup) : [home]) {
        const defined = lookup.names.get(JSON.stringify([fold(target), fold(name)])) ?? lookup.names.get(JSON.stringify(['', fold(name)]))
        if (!defined) continue
        if (formula[end] === '(') for (const own of [name.toUpperCase(), name.toUpperCase() + UNMARKED]) functions.delete(own)
        if (seen.has(defined)) continue
        seen.add(defined)
        visit(defined.ref, target, true)
      }
    }
  }
  visit(f, sheet)
  // These stretch a range, and with LET or LAMBDA that range can be a parameter.
  if ((functions.has('LET') || functions.has('LAMBDA')) && [...STRETCHES].some((name) => functions.has(name))) moving = true
  // With LET, INDIRECT or a name that calculates its range, the lengths cannot be compared.
  const unclear = moving || calculatedName
  if (functions.has('LOOKUP'))
    listRefs(f, sheet, book, undefined, ({ short, calculated }) => {
      // Not a function the engine has, so the formula counts as one it cannot calculate.
      if (short || unclear) functions.add('LOOKUP past its result range')
      if (calculated) moving = true
    })
  return { functions, moving }
}

/** Whether a formula with these functions finds the cells it reads while calculating, so that no reference shows them. */
export const picks = (functions: Set<string> | undefined) => !!functions && (functions.has('INDIRECT') || functions.has('OFFSET'))
/** The same of the text of a rule or a name. The names it uses are to be asked for themselves. */
export const picksCells = (f: string, sheet: string, book: RawBook) => /INDIRECT|OFFSET/i.test(f) && (f.length > MAX_FORMULA || picks(listFunctions(f, sheet, book).functions))
