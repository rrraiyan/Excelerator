// The only file that imports formualizer.
import { type CellValue, initializeWasm, listBuiltinFunctions, Workbook, type WorkbookApi } from 'formualizer'
import { type CellRef, type Edit, FAILED_REASON, key, type Level, type RawBook, type Value } from '../types'
import { irr, mdeterm, minverse, mmult, text } from './functions'
import { forEngine } from './prepare'
import { buildGraph, type Graph } from './graph'

export interface Engine {
  level: Level
  lookOnlyReason?: string
  /** False when results are the ones stored in the file, because nothing was calculated. */
  calculated: boolean
  graph: Graph
  get(r: CellRef): Value
  /** Results that may differ after these edits. Call after calculate(). Not complete means: do not save. */
  affected(edited: CellRef[]): { cells: CellRef[]; complete: boolean }
  set(edits: Edit[]): void
  calculate(): void
  reset(): void
  /** The edited workbook as a file. Only for level `full`, after calculate(). */
  toBytes(): Uint8Array
  close(): void
}

const REASONS = {
  macros: 'This workbook contains macros. They were not run.',
  slow: 'This workbook needs too much time or memory to calculate here, so you see the results stored in the file and cannot try changes.',
  failed: FAILED_REASON,
  big: 'This workbook is too large to calculate here, so you see the results stored in the file and cannot try changes.',
}
/** More changed blocks than this and the engine only names the sheets. */
const MAX_CHANGES = 100_000
/** More changed cells than this and they are not listed one by one. */
const MAX_CHANGED_CELLS = 2_000_000

/** The engine's own defaults stop at far smaller workbooks. A million formulas need about 1.5 GB of memory. */
const SIZES = { maxFormulaCells: 1_000_000, maxCells: 2_000_000, maxInputBytes: 500_000_000, maxWorksheetBytes: 128 * 1024 * 1024, maxExpandedBytes: 1_000_000_000, maxOutputBytes: 1_000_000_000 }

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const isSizeError = (error: unknown) => /limit|exceed|too large|memory/i.test(message(error))

function storedOnly(book: RawBook, level: Level, lookOnlyReason: string): Engine {
  const cells = new Map(book.sheets.flatMap((s) => s.cells.map((c) => [key({ sheet: s.name, row: c.row, col: c.col }), c.value ?? null] as const)))
  const refuse = () => {
    throw new Error('This workbook was not calculated')
  }
  let graph: Graph | undefined
  return {
    level,
    lookOnlyReason,
    calculated: false,
    get graph() {
      return (graph ??= buildGraph(book))
    },
    get: (r) => cells.get(key(r)) ?? null,
    affected: refuse,
    set: refuse,
    calculate: refuse,
    reset: () => {},
    toBytes: refuse,
    close: () => {},
  }
}

/** Never throws: it also runs after the engine has failed. */
function release(workbook: WorkbookApi | undefined) {
  for (const step of [() => workbook?.hasPreservingSink && workbook.closePreserving(), () => workbook?.free()])
    try {
      step()
    } catch {
      // Nothing more can be released.
    }
}

let beside: WorkbookApi | undefined
/** The engine's own TEXT. Once a function has our version in a workbook, the engine's can only be asked in another one. */
function engineText(value: CellValue, format: CellValue): CellValue {
  if (!beside) {
    beside = new Workbook()
    beside.addSheet('S')
    beside.setFormula('S', 1, 3, '=TEXT(A1,B1)')
  }
  beside.setValue('S', 1, 1, value)
  beside.setValue('S', 1, 2, format)
  return beside.evaluateCell('S', 1, 3)
}

/**
 * Our own versions where the engine's give up, or where it has none. This has to happen before the first calculation. Not for a workbook that
 * can be saved: the engine then leaves out the result of every formula that uses them, or depends on one.
 */
function addFunctions(workbook: WorkbookApi, date1904: boolean) {
  const always = { allowOverrideBuiltin: true, volatile: false, deterministic: true }
  workbook.registerFunction('IRR', irr, { minArgs: 1, maxArgs: 2, ...always })
  workbook.registerFunction('MMULT', mmult, { minArgs: 2, maxArgs: 2, ...always })
  workbook.registerFunction('MINVERSE', minverse, { minArgs: 1, maxArgs: 1, ...always })
  workbook.registerFunction('MDETERM', mdeterm, { minArgs: 1, maxArgs: 1, ...always })
  workbook.registerFunction('TEXT', text(engineText, date1904), { minArgs: 2, maxArgs: 2, ...always })
}

/** Opens for saving and proves that saving works. Undefined when it does not. */
function openForSaving(bytes: Uint8Array): WorkbookApi | undefined {
  let workbook: WorkbookApi | undefined
  try {
    workbook = Workbook.openPreserving(bytes, { profile: 'workbook', limits: SIZES })
    workbook.evaluateAll()
    if (workbook.toPreservedXlsxBytes().caches_invalidated) throw new Error('A saved copy would lose results')
    return workbook
  } catch {
    // The engine lists what it cannot preserve only by refusing it. The normal mode is tried next.
    release(workbook)
    return undefined
  }
}

/** Without `save` the workbook is opened for looking and trying only, with our own functions in place. */
export async function openEngine(bytes: Uint8Array, book: RawBook, { calculate = true, save = true, maxChanges = MAX_CHANGES }: { calculate?: boolean; save?: boolean; maxChanges?: number } = {}): Promise<Engine> {
  if (!calculate) return storedOnly(book, 'look-only', REASONS.slow)
  await initializeWasm()

  let workbook = book.hasMacros || !save ? undefined : openForSaving(bytes)
  const full = !!workbook
  for (const refused of [false, true]) {
    if (workbook) break
    try {
      workbook = Workbook.fromXlsxBytes(forEngine(bytes, book, refused))
      addFunctions(workbook, book.date1904)
      workbook.setTemporalEgress('serial')
      workbook.evaluateAll()
    } catch (error) {
      release(workbook)
      workbook = undefined
      if (isSizeError(error)) return storedOnly(book, 'big', REASONS.big)
    }
  }
  if (!workbook) return storedOnly(book, 'look-only', REASONS.failed)
  const open = workbook

  const graph = buildGraph(book)
  const sheets = new Map<string, ReturnType<WorkbookApi['sheet']>>()
  const typed = new Map(book.sheets.flatMap((s) => s.cells.map((c) => [key({ sheet: s.name, row: c.row, col: c.col }), c.value ?? null] as const)))
  const edited = new Map<string, CellRef>()
  let changed: CellRef[] = []
  let complete = true
  let closed = false

  function get({ sheet: name, row, col }: CellRef): Value {
    let sheet = sheets.get(name)
    if (!sheet) sheets.set(name, (sheet = open.sheet(name)))
    const value: unknown = sheet.getValue(row, col)
    if (value === null || value === undefined) return null
    if (typeof value === 'string' && value.startsWith('#')) {
      // An error and a text that looks like one both arrive as text here.
      const { value: exact } = open.inspectCell({ sheet: name, row, column: col }).cell
      return exact && typeof exact === 'object' && 'kind' in exact && exact.kind === 'error' ? { error: exact.code } : value
    }
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value
    throw new Error(`Unexpected value from the engine: ${typeof value}`)
  }

  function calculateAll() {
    const delta = open.evaluateAllWithDelta({ maxDeltaRecords: maxChanges })
    if (delta.overflowSheets.length) complete = false
    let size = changed.length
    for (const area of delta.changed) {
      size += (area.endRow - area.startRow + 1) * (area.endColumn - area.startColumn + 1)
      if (size > MAX_CHANGED_CELLS) {
        complete = false
        return
      }
      for (let row = area.startRow; row <= area.endRow; row++) for (let col = area.startColumn; col <= area.endColumn; col++) changed.push({ sheet: area.sheet, row, col })
    }
  }

  return {
    level: full ? 'full' : 'look-only',
    ...(!full && book.hasMacros && { lookOnlyReason: REASONS.macros }),
    calculated: true,
    graph,
    get,
    affected(from) {
      if (!from.length) return { cells: [], complete }
      const own = new Set(from.map(key))
      const cells = new Map<string, CellRef>()
      for (const cell of [...changed, ...graph.downstream([...from, ...changed])]) if (!own.has(key(cell))) cells.set(key(cell), cell)
      return { cells: [...cells.values()], complete }
    },
    set(edits) {
      for (const { ref } of edits) if (graph.isResult(ref)) throw new Error('Only typed values can be changed, not results')
      if (full) open.applyPreservingEdits(edits.map(({ ref, value }) => [ref.sheet, ref.row, ref.col, value] as const))
      else for (const { ref, value } of edits) open.setValue(ref.sheet, ref.row, ref.col, value)
      for (const { ref } of edits) edited.set(key(ref), ref)
    },
    calculate: calculateAll,
    reset() {
      if (!edited.size) return
      for (const [name, { sheet, row, col }] of edited) {
        if (full) open.revertPreservingCell(sheet, row, col)
        else {
          const value = typed.get(name) ?? null
          open.setValue(sheet, row, col, value && typeof value === 'object' ? { kind: 'error', code: value.error } : value)
        }
      }
      edited.clear()
      calculateAll()
      changed = []
      complete = true
    },
    toBytes() {
      if (!full) throw new Error('This workbook is open for looking only')
      return open.toPreservedXlsxBytes().bytes
    },
    close() {
      if (!closed) release(open)
      closed = true
    },
  }
}

let known: Set<string> | undefined
/** Whether the engine calculates this function. */
export function knowsFunction(name: string) {
  known ??= new Set(['MMULT', 'MINVERSE', 'MDETERM', ...listBuiltinFunctions().flatMap((f) => [f.name, ...f.aliases]).map((n) => n.toUpperCase())])
  return known.has(name)
}
