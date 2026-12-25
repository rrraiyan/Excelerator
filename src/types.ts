import type { buildMap, buildTour, profileLists } from './analysis/structure'
import type { Area } from './package/refs'

export type Value = number | string | boolean | null | { error: string }
export type CellRef = { sheet: string; row: number; col: number }
/** `arrayRef` is set on every cell filled by an array formula or a what-if data table, so a value there without a formula is a result, not a typed number. */
export type RawCell = { row: number; col: number; value: Value | undefined; formula?: string; arrayRef?: string; numFmt?: string }
export type RawSheet = { name: string; path: string; hidden: boolean; cells: RawCell[]; merges: string[]; dataTables: string[]; tables: { name: string; ref: string; columns: string[]; headerRows: number; totalsRows: number }[]; rowCount: number; colCount: number; columns: ColumnSummary[]; sheetLinks: { to: string; count: number }[] }   // big: cells holds only the first 50 rows
/** Counts cover every filled cell, header included. A formula group with an empty pattern holds all formulas beyond the first 500 different ones, or beyond what fits in memory; its example can then be empty. */
export type ColumnSummary = { col: number; numFmt?: string /* of its first number */; header: string | null; filled: number; numbers: number; typed: number /* numbers that are not results */; texts: number; errors: number; min?: number; max?: number; common?: [string, number][]; formulas: { pattern: string; example: string; at: CellRef; count: number }[] }
export type RawBook = { big: boolean; cellCount: number; sheets: RawSheet[]; names: { name: string; sheet?: string; ref: string }[]; externalLinks: string[]; otherRefs: { ref: string; from?: string }[] /* full addresses used by charts, validations, conditional formats, pivots, form controls, and the sheet each of those is on, where known */; rulesPick: boolean /* a validation, conditional format or sparkline finds its cells with INDIRECT or OFFSET */; hasMacros: boolean; date1904: boolean; fingerprint: string; asShown?: true /* Excel rounds every number to what its cell shows */; missedLinks?: string[] /* sheets where a link made by something other than a formula may not have been found */ }
export type Refusal = { code: 'password' | 'old-format' | 'damaged' | 'not-excel' | 'too-big'; message: string; next: string }
export type Trust = 'matched' | 'random' | 'mismatch' | 'nostored' | 'unchecked'
export type Level = 'full' | 'look-only' | 'big'
/** Here and not with the engine's other reasons, because the engine itself may fail to load. */
export const MISSING_REASON = 'The calculator could not be loaded, so you see the results stored in the file. Load this page again to try once more.'
export const FAILED_REASON = 'This workbook could not be calculated here, so you see the results stored in the file and cannot try changes.'
export const CANNOT = 'This change could not be worked out here. Your file is not changed.'
export const CHANGED = 'This file was changed, moved or deleted since you opened it. Open it again to see it as it is now.'
export const key: (r: CellRef) => string = (r) => JSON.stringify([r.sheet, r.row, r.col])

/** Whether two values are the same number, text or error. Here, and not beside the engine, so that comparing does not load it. */
export function sameValue(a: Value, b: Value): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b))
  if (a && b && typeof a === 'object' && typeof b === 'object') return a.error === b.error
  return a === b
}
/** A sheet's name as it is shown. Spaces at its ends are easy to miss and make a sentence look wrong. */
export const sheetTitle = (name: string) => name.trim() || 'Sheet without a name'
export type Sign = '+' | '-' | '*' | '/'
/**
 * Something that may be worth a second look. `refs` are its cells, or `sheets` is set when it is about sheets as a whole.
 * `some` means that there can be more than it has: these are the first 100, or those in the first rows of a big book.
 */
export type Check = { id: string; kind: string; title: string; why: string; act: string; refs: CheckedCell[]; sheets?: string[]; some?: 'first' | 'rows' }
/** `why` and `act` are about this one cell. */
export type CheckedCell = CellRef & { name: string; why: string; act: string }
/** What the page asks about the open workbook. */
export type Ask =
  | { type: 'rows'; sheet: string; from: number; to: number }
  /** `map`: the map asks. In a big book it reads beside the open number, and neither ends what the other waits for. */
  | { type: 'cell'; ref: CellRef; map?: true }
  | { type: 'area'; sheet: string; area: Area; map?: true }
  | { type: 'rename'; corrections: Record<string, string> }
  /** `edits` are all the numbers to try, not a change to the last try. `of` is the cell whose results are asked for. */
  | { type: 'try'; edits: Edit[]; of?: CellRef; /** The numbers to keep in view, or else the main results. */ watch?: CellRef[] }
  /** `near`: only the results that use it directly. */
  | { type: 'moves'; ref: CellRef; near?: true }
  | { type: 'inputs' }
  | { type: 'find'; text: string; only?: Only }
  /** The next cell of a sheet, row by row, that `show` asks for. After the last one comes the first. */
  | { type: 'next'; sheet: string; show: Show; from: { row: number; col: number }; back?: true }
/** Which cells to show. `changed`: they show something else while numbers are tried. */
export type Show = 'typed' | 'result' | 'error' | 'changed' | 'watched'
export type Only = { sheet?: string; show?: Show }
/** `nth` of `total` cells, counted from 1. Without a cell when there is none. */
export type Next = { total: number; row?: number; col?: number; nth?: number; partly?: true }
export type Edit = { ref: CellRef; value: number }
export type WorkerRequest = { id: number; file: Blob; calculate: boolean } | { id: number; ask: Ask }
/** `share` is how much of the file has been read, from 0 to 1. */
/** `fetching`: what calculates is on its way, which takes long only the first time and over a slow connection. */
export type Progress = { stage: 'reading' | 'fetching' | 'calculating'; share?: number }
/**
 * `rough` means that the text is not what Excel shows, because its format could not be followed. `now` is what a cell
 * shows while other numbers are tried, only when that differs. `unsure`: Excel may show something else.
 */
type Shown = { value: string; rough?: true; now?: string; unsure?: true }
/** A cell or block that is named somewhere, with what it shows. A block has no value of its own. `trust` is of a result. */
/** `kind` is not told of a block. `unread`: in a big book, a cell whose row was not read, so nobody knows what it is. */
export type Used = Shown & { label: string; address: string; area: Area; trust?: Trust; kind?: Kind | 'empty' | 'unread' }
/** Where a cell that only copies another one gets its number. `via` are the copies stepped over, in order, the first one included. */
export type Source = { area: Area; via: CellRef[]; kind?: Kind }
/** A cell a formula uses, or a number written in it. `share` is the size beside the largest line, from 0 to 1, and `was` the one it has in the file, while another number is tried. */
export type Line = { sign: Sign } & ({ number: string } | (Used & { share?: number; was?: number; source?: Source }))
export type Breakdown = { how: 'copy' | 'added' | 'average' | 'steps'; lines: Line[]; rounded?: true /* the numbers as shown do not give the total as shown */ }
/** A result that probably matters, with its value as Excel stored it. `value` is null when none is stored. */
export type MainResult = { ref: CellRef; name: string; found: boolean /* the name is a label found nearby */; value: string | null; rough?: true; now?: string; unsure?: true; trust: Trust }
export type Kind = 'typed' | 'text' | 'result'
/** A filled cell of the grid. `number` marks a value that stands to the right. */
export type GridCell = { row: number; col: number; text: string; rough?: true; now?: string; unsure?: true; kind: Kind; number?: true; trust?: Trust }
/** Why other numbers cannot be tried: the file is too large, could not be calculated or takes too long, no result was the same as in Excel, it has no formula, or Excel rounds every number in it to what is shown. */
export type Untried = 'big' | 'missing' | 'failed' | 'slow' | 'unconfirmed' | 'unused' | 'rounded'
/** All that the explanation of one cell shows. `from` says where the name comes from; with 'none' it is the address. A typed number has `tryable` or `untried`, and a date neither. `mayUse`: something other than a formula may use the cell, such as a chart, or some links cannot be seen. */
export type Explained = Shown & { name: string; from: 'nearby' | 'yours' | 'none'; kind: Kind | 'empty'; number?: true; trust?: Trust; sentence: string | null; formula?: string; filled?: Filled; parts: Used[]; steps?: Breakdown; tryable?: { value: number; percent?: true }; untried?: Untried; mayUse?: 'other' | 'unseen' }
/** A cell another one fills: the formula of an array, or a what-if table. `area` is what there is to open. */
export type Filled = { table: boolean; address: string; area: Area }
/** The first filled cells of a block, and how many it has. `partly`: a big book, where only the first rows of the block were read. */
export type Listed = { address: string; cells: (Used & { kind: Kind })[]; total: number; partly?: true }
type List = ReturnType<typeof profileLists>[number]
/** `holds` says in words what a column of a list holds. */
type ListColumn = { name: string; blanks?: number; holds: string; rough?: true }
/** What the page shows about a workbook. */
export type Overview = {
  fingerprint: string
  /** The sheets in the order of the guided tour. */
  tour: string[]
  level: Level
  reason?: string
  cells: number
  typed: number
  formulas: number
  results: Partial<Record<Trust, number>>
  /** No formula has a result stored in the file. */
  noneStored: boolean
  /** Some formulas find the cells they read while they work, so a link between cells or sheets can be missing. */
  unseen: boolean
  macros: boolean
  /** `rows` and `cols` reach to the last filled cell. `rough`: some value on it is not shown as Excel shows it. `named`: something other than a formula, such as a chart or a list of choices, links it to another sheet. */
  sheets: (ReturnType<typeof buildMap>['sheets'][number] & { kind: ReturnType<typeof buildTour>[number]['kind']; rows: number; cols: number; rough: boolean; named: boolean })[]
  /** The sheet to show first. */
  first: string | undefined
  links: ReturnType<typeof buildMap>['links']
  lists: (Omit<List, 'columns'> & { columns: ListColumn[] })[]
  things: Check[]
  /** Why no number can be tried, where none can. */
  untried?: Untried
  /** Null when the file is too large to calculate, and so has none. */
  main: MainResult[] | null
}
export type Opened = { refusal: Refusal } | { overview: Overview }
/** A cell on a sheet. */
export type Target = Used & { sheet: string }
/**
 * The results while numbers are tried, or why that could not be done. `watched` are the numbers kept in view, and
 * `targets` those of them that the asked cell reaches. When it reaches none, they are the `nearest` results instead.
 * `moved`: how many results show something else now, of those the asked cell reaches, and `unsure`: in how many Excel may. `kept`: the edits were refused,
 * and what was tried before stays. Without it that is gone.
 */
export type Tried = { main: MainResult[] | null; watched: Target[]; targets: Target[]; nearest?: true; moved: number; unsure?: number } | { cannot: string; kept?: true }
/** Cells in one line that are worked out the same way, or a single one. `moved`: how many of them show something else now. */
export type Group = Target & { count: number; moved: number; /** A formula uses some of them. */ used?: true }
/** `cells` are all of them, also those of the groups left out. */
export type Groups = { cells: number; groups: Group[] }
/** What a number moves: the results that use it directly, all it reaches, and those kept in view at the end. */
export type Moves = { next: Groups; all: Groups; ends: Target[] }
/** A typed number worth trying. `toResult`: it moves a main result. */
export type Input = Target & { moves: number; toResult?: true }
/** `more`: there are further cells. `partly`: not everything was searched. */
export type Found = { sheets: string[]; cells: (Used & { sheet: string; kind: Kind })[]; more: boolean; partly?: true }
/** What changes when names are corrected. */
export type Renamed = Pick<Overview, 'main' | 'things'>
export type WorkerResponse =
  | { id: number; progress: Progress }
  | { id: number; opened: Opened }
  | { id: number; answer: unknown }
  /** A newer ask made this one pointless. */
  | { id: number; aborted: true }
  | { id: number; error: string }
