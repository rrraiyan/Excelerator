// Works out what other typed numbers would change. A number it gives is a try, and never the file's own.
import { shown } from '../analysis/format'
import { parseArea } from '../package/refs'
import { type CellRef, type Edit, key, type RawBook, type RawCell, sameValue, type Value } from '../types'
import { openEngine } from './engine'
import { hardRates } from './functions'
import { type Graph, isResult } from './graph'
import { assignTrust } from './trust'

/** What a cell shows while numbers are tried, where that is not what the file says. */
export type Changed = { now?: string; rough?: true; unsure?: true }
export type Trial = {
  /** Tries exactly these numbers. An empty list puts everything back. `main` are unsure when the reach cannot be told. */
  set(edits: Edit[], main: CellRef[]): Map<string, Changed>
  /** The values of the last `set`, by cell: the tried numbers, and all that they reach and is not unsure. */
  values(): Map<string, Value>
  close(): void
}

/** Functions the engine has whose results can differ from Excel's on other numbers than the stored ones. */
const RISKY = new Set('CONFIDENCE CONFIDENCE.NORM CONFIDENCE.T CUMIPMT CUMPRINC TDIST T.DIST T.DIST.2T T.DIST.RT TINV T.INV T.INV.2T FREQUENCY CHITEST CHISQ.TEST XNPV XIRR MIRR SERIESSUM SEQUENCE BETAINV BETA.INV CRITBINOM BINOM.INV CHIINV CHISQ.INV FINV F.INV'.split(' '))
/** Functions that can turn an error into something that looks like a result. */
const HIDES_ERRORS = new Set('IFERROR IFNA ISERROR ISERR ISNA ISNUMBER ERROR.TYPE'.split(' '))
const RATES = new Set(['IRR'])

/** Functions that can find another row when a number changes. TEXT is here for the same reason: its result is looked up or compared. */
const LOOKUPS = new Set('VLOOKUP HLOOKUP LOOKUP MATCH XLOOKUP XMATCH TEXT'.split(' '))
/** For what a what-if table is fed by, TEXT alone does not count. */
const TABLE_LOOKUPS = new Set([...LOOKUPS].filter((name) => name !== 'TEXT'))
const LOOKUP_CALL = /(?<![\w.])(?:_xlfn\.)?(VLOOKUP|HLOOKUP|LOOKUP|MATCH|XLOOKUP|XMATCH|TEXT)\(/gi
/** Whether the arguments of a lookup ask for an exact match. LOOKUP and TEXT have no such form. */
const EXACT: Record<string, (args: string[]) => boolean> = {
  VLOOKUP: (args) => args.length === 4 && /^(FALSE|0)$/i.test(args[3]!),
  HLOOKUP: (args) => args.length === 4 && /^(FALSE|0)$/i.test(args[3]!),
  MATCH: (args) => args.length === 3 && args[2] === '0',
  // The search modes 2 and -2 take the list to be sorted.
  XLOOKUP: (args) => ['', '0'].includes(args[4] ?? '') && ['', '1', '-1'].includes(args[5] ?? ''),
  XMATCH: (args) => ['', '0'].includes(args[2] ?? '') && ['', '1', '-1'].includes(args[3] ?? ''),
}

/**
 * Whether every lookup written in the formula plainly asks for an exact match, and there is one written. Without `text`,
 * TEXT is passed over.
 */
export function exact(formula: string, text = true): boolean {
  // An apostrophe or a quote in a column name, such as ['#No] or [5"], would be taken for the start of a sheet name or a text.
  if (/\[[^\]]*['"]/.test(formula)) return false
  // Texts and sheet names can hold commas and brackets.
  const plain = formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, '_')
  const found = [...plain.matchAll(LOOKUP_CALL)].filter((call) => text || call[1]!.toUpperCase() !== 'TEXT')
  return found.length > 0 && found.every((call) => {
    const args = ['']
    let depth = 0
    for (const c of plain.slice(call.index + call[0].length)) {
      if (!depth && c === ')') break
      if ('({['.includes(c)) depth++
      else if (')}]'.includes(c)) depth--
      if (c === ',' && !depth) args.push('')
      else args[args.length - 1] += c
    }
    return !!EXACT[call[1]!.toUpperCase()]?.(args.map((a) => a.trim()))
  })
}

/** Closer than this, beside the larger one, two numbers are the same one worked out twice. */
const NOISE = 1e-14
/** Below this size a number shown without a digit from 1 to 9 is noise around nothing. */
const TINY = 1e-6

/** Whether a tried value is the one the engine had before anything was tried. */
function unchanged(value: Value, before: Value) {
  if (typeof value === 'number' && typeof before === 'number') return Math.abs(value - before) <= NOISE * Math.max(Math.abs(value), Math.abs(before))
  return kind(value) === kind(before) && sameValue(value ?? '', before ?? '')
}

const calls = (graph: Graph, r: CellRef, names: Set<string>) => [...(graph.functions(r) ?? [])].some((name) => names.has(name))
/** Number, text, true or false, or error. An empty result counts as an empty text. */
const kind = (value: Value | undefined) => typeof (value ?? '')

/**
 * The results of the what-if tables that a risky formula feeds. The formulas a table uses stand along its edge, and it
 * has no functions of its own to tell.
 */
function riskyTables(book: RawBook, graph: Graph, isRisky: (r: CellRef) => boolean): CellRef[] {
  if (!book.sheets.some((s) => s.dataTables.length)) return []
  const risky = book.sheets.flatMap((s) => s.cells.filter(isResult).map((c) => ({ sheet: s.name, row: c.row, col: c.col }))).filter(isRisky)
  const fed = new Set([...risky, ...graph.downstream(risky)].map(key))
  return book.sheets.flatMap((s) =>
    s.dataTables.flatMap((ref) => {
      const area = parseArea(s.name, ref)
      if (!area) return []
      const { r1, c1, r2, c2 } = area
      const [top, left] = [Math.max(1, r1 - 1), Math.max(1, c1 - 1)]
      const onEdge = ({ row, col }: RawCell) => (row === top && col >= left && col <= c2) || (col === left && row >= r1 && row <= r2)
      if (!s.cells.some((c) => onEdge(c) && fed.has(key({ sheet: s.name, row: c.row, col: c.col })))) return []
      return s.cells.filter((c) => c.row >= r1 && c.row <= r2 && c.col >= c1 && c.col <= c2).map((c) => ({ sheet: s.name, row: c.row, col: c.col }))
    }),
  )
}

export async function openTrial(bytes: Uint8Array, book: RawBook): Promise<Trial> {
  const engine = await openEngine(bytes, book, { save: false })
  try {
    if (!engine.calculated) throw new Error('This workbook could not be calculated')
    const cells = new Map<string, RawCell>(book.sheets.flatMap((s) => s.cells.map((c) => [key({ sheet: s.name, row: c.row, col: c.col }), c] as const)))
    const unmatched = [...assignTrust(book, engine)].flatMap(([id, trust]) => {
      if (trust === 'matched') return []
      const [sheet, row, col] = JSON.parse(id) as [string, number, number]
      return [{ sheet, row, col }]
    })
    /** Results this engine did not get right to begin with or may not get right later, and all that depend on them. */
    const seeds = [...unmatched, ...riskyTables(book, engine.graph, (r) => calls(engine.graph, r, RISKY))]
    const doubtful = new Set([...seeds, ...engine.graph.downstream(seeds)].map(key))
    const rateTables = new Set(riskyTables(book, engine.graph, (r) => calls(engine.graph, r, RATES)).map(key))
    /** What this engine gives before anything is tried. */
    const before = new Map([...cells].flatMap(([id, cell]) => {
      if (!isResult(cell)) return []
      const [sheet, row, col] = JSON.parse(id) as [string, number, number]
      return [[id, engine.get({ sheet, row, col })] as const]
    }))
    // A name can hold a lookup that the formula using it does not show.
    /** Whether a formula looks something up in a way that may find another row in Excel. */
    const looseBy = (lookups: Set<string>, text: boolean) => {
      const named = book.names.some((n) => [...n.ref.matchAll(LOOKUP_CALL)].some((call) => text || call[1]!.toUpperCase() !== 'TEXT'))
      return (r: CellRef) => {
        if (!calls(engine.graph, r, lookups)) return false
        const formula = cells.get(key(r))!.formula
        return named || formula === undefined || !exact(formula, text)
      }
    }
    const loose = looseBy(LOOKUPS, true)
    /** The cells that can hide an error of one of these lookups, its own cell or any it feeds. */
    const hiding = (lookups: CellRef[]) => new Set([...lookups, ...engine.graph.downstream(lookups)].filter((r) => calls(engine.graph, r, HIDES_ERRORS)).map(key))
    // A what-if table tries its own numbers in the lookups behind its edge, whichever numbers were tried here.
    const hidden = hiding(book.sheets.flatMap((s) => s.cells.filter(isResult).map((c) => ({ sheet: s.name, row: c.row, col: c.col }))).filter(loose))
    // Behind its edge, the lookup cannot be seen for each number of a table, so there any loose one counts.
    const lookupTables = new Set([...riskyTables(book, engine.graph, (r) => hidden.has(key(r))), ...riskyTables(book, engine.graph, looseBy(TABLE_LOOKUPS, false))].map(key))

    /** Nothing when the text is the one of the stored value. */
    function now(id: string, value: Parameters<typeof shown>[1] | undefined): Changed | undefined {
      const cell = cells.get(id)!
      const tried = shown(book, value ?? null, cell.numFmt)
      return tried.value === shown(book, cell.value ?? null, cell.numFmt).value ? undefined : { now: tried.value, ...(tried.rough && { rough: true }) }
    }

    /** What a result shows now, when that is a real change and not only noise far behind the point. */
    function changed(id: string, value: Value): Changed | undefined {
      const was = before.get(id)!
      if (unchanged(value, was)) return undefined
      const change = now(id, value)
      const tiny = typeof value === 'number' && typeof was === 'number' && Math.abs(value) < TINY && Math.abs(was) < TINY
      const stored = cells.get(id)!
      return change && tiny && !/[1-9]/.test(change.now! + shown(book, stored.value ?? null, stored.numFmt).value) ? undefined : change
    }

    let known = new Map<string, Value>()
    return {
      values: () => known,
      set(edits, main) {
        known = new Map()
        engine.reset()
        const found = new Map<string, Changed>()
        if (!edits.length) return found
        engine.set(edits)
        const hard = hardRates
        engine.calculate()
        // A rate that was hard to find may be one that Excel does not find at all.
        const gaveUp = hardRates > hard
        const { cells: affected, complete } = engine.affected(edits.map((e) => e.ref))
        const results = affected.filter((r) => cells.has(key(r)) && isResult(cells.get(key(r))!))
        const values = new Map(results.map((r) => [key(r), engine.get(r)]))
        // Where such a lookup is reached, Excel may give an error where we give none, or none where we give one.
        const fooled = hiding(results.filter(loose))
        const wrong = results.filter((r) => {
          if (calls(engine.graph, r, RISKY) || (gaveUp && (calls(engine.graph, r, RATES) || rateTables.has(key(r))))) return true
          if (lookupTables.has(key(r)) || fooled.has(key(r))) return true
          const value = values.get(key(r))!
          const stored = cells.get(key(r))!.value ?? null
          // Where we find nothing Excel may find a value, also when the file holds the same error.
          if (value !== null && typeof value === 'object' && loose(r)) return true
          // A number put in place of an error looks like a result too.
          if (calls(engine.graph, r, HIDES_ERRORS) && kind(value) !== kind(stored)) return true
          return value !== null && typeof value === 'object' && value.error !== '#DIV/0!' && !sameValue(value, stored)
        })
        const doubted = new Set([...wrong, ...engine.graph.downstream(wrong)].map(key))

        for (const { ref, value } of edits) {
          known.set(key(ref), value)
          const change = now(key(ref), value)
          if (change) found.set(key(ref), change)
        }
        for (const [id, value] of values) {
          const change = !complete || doubtful.has(id) || doubted.has(id) ? { unsure: true as const } : changed(id, value)
          if (change) found.set(id, change)
          if (!change?.unsure) known.set(id, value)
        }
        if (!complete) for (const r of main) found.set(key(r), { unsure: true })
        return found
      },
      close: () => engine.close(),
    }
  } catch (error) {
    engine.close()
    throw error
  }
}
