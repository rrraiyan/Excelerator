// What a result is made from, line by line. Only where the lines clearly lead to the number Excel stored.
import { isResult } from '../engine/graph'
import type { Area } from '../package/refs'
import { type CellRef, key, type RawBook, type RawCell, sameValue, type Sign, type Value } from '../types'
import { asShown } from './format'
import { cellOf, isSingle, labelFor, type Node, rowsOf, treeOf } from './labels'

/** A cell the formula uses, or a number written in it. `value` is null for an empty cell. */
export type Term = { sign: Sign } & ({ number: number } | { ref: CellRef; label: string; value: Value; numFmt?: string; share?: number; was?: number })
type Found = { how: 'copy' | 'added' | 'average' | 'steps'; lines: Term[]; rounded?: true }

/** More lines than these are not read. */
const MAX_LINES = 24
/** More copies than these in a row and the way is not followed. */
const MAX_STEPS = 20

/** A reference or number of the tree. `counted`: inside SUM or AVERAGE, which leave out what is not a number. */
type Leaf = { sign: Sign } & ({ number: number } | { area: Area; counted?: true })

const OTHER: Record<Sign, Sign> = { '+': '-', '-': '+', '*': '/', '/': '*' }

/**
 * The leaves of a chain of `+` and `-`, or of `*` and `/`: `signs` is the pair, turned round inside what is taken away
 * or divided by. False when the tree is anything else.
 */
function chain(node: Node, sign: Sign, out: Leaf[]): boolean {
  const adding = sign === '+' || sign === '-'
  if (node.type === 'number') out.push({ sign, number: node.value })
  else if (node.type === 'ref' && isSingle(node.area)) out.push({ sign, area: node.area })
  else if (node.type === 'pair' && (adding ? node.op === '+' || node.op === '-' : node.op === '*' || node.op === '/'))
    return chain(node.a, sign, out) && chain(node.b, node.op === '-' || node.op === '/' ? OTHER[sign] : sign, out)
  else if (node.type === 'minus' && adding) return chain(node.of, OTHER[sign], out)
  else if (node.type === 'call' && node.name === 'SUM' && adding) return counted(node.args, sign, out)
  else return false
  return true
}

function counted(args: Node[], sign: Sign, out: Leaf[]): boolean {
  return args.every((arg) => arg.type === 'ref' && out.push({ sign, area: arg.area, counted: true }) > 0)
}

/**
 * The lines of the formula of `ref`, or undefined when they cannot be told or do not give what Excel stored.
 * `read` says whether a big book has the rows of a block. `tried` has the values to take in place of the stored ones, by cell.
 */
export function breakdown(book: RawBook, ref: CellRef, corrections: Record<string, string>, read: (area: Area) => boolean = () => true, tried?: Map<string, Value>): Found | undefined {
  const now = (at: CellRef, used: RawCell | undefined) => {
    const id = tried?.size ? key(at) : ''
    return tried?.has(id) ? tried.get(id) : used?.value
  }
  const cell = cellOf(book, ref)
  const goal = now(ref, cell)
  if (!cell || typeof goal !== 'number') return undefined
  const tree = treeOf(book, ref, cell)
  if (!tree) return undefined
  const average = tree.type === 'call' && tree.name === 'AVERAGE'
  const product = tree.type === 'pair' && (tree.op === '*' || tree.op === '/')
  const leaves: Leaf[] = []
  // A number on its own is made from nothing.
  if (tree.type === 'number' || !(average ? counted(tree.args, '+', leaves) : chain(tree, product ? '*' : '+', leaves))) return undefined

  const lines: Term[] = []
  const add = (sign: Sign, at: CellRef, used: RawCell | undefined, value: Value) =>
    lines.push({ sign, ref: at, label: labelFor(book, at, corrections).text, value, ...(used?.numFmt !== undefined && { numFmt: used.numFmt }) })
  for (const leaf of leaves) {
    if ('number' in leaf) lines.push(leaf)
    else {
      const { area, sign } = leaf
      if (!read(area)) return undefined
      const { sheet, r1, c1 } = area
      if (!leaf.counted) {
        const at = { sheet, row: r1, col: c1 }
        const used = cellOf(book, at)
        const value = now(at, used)
        const empty = !used || (value === null && !isResult(used))
        // Excel may read a text as a number here, or not at all.
        if (!empty && typeof value !== 'number') return undefined
        add(sign, at, used, empty ? null : value!)
      } else {
        const rows = rowsOf(book, sheet)!
        const last = Math.min(area.r2, book.sheets.find((s) => s.name === sheet)!.rowCount)
        for (let row = r1; row <= last && lines.length <= MAX_LINES; row++)
          for (const used of rows.get(row) ?? []) {
            if (used.col < c1 || used.col > area.c2) continue
            const at = { sheet, row, col: used.col }
            const value = now(at, used)
            // What it would add is not known.
            if ((value === undefined && isResult(used)) || (value !== null && typeof value === 'object')) return undefined
            if (typeof value === 'number') add(sign, at, used, value)
          }
      }
    }
    if (lines.length > MAX_LINES) return undefined
  }
  if (!lines.length) return undefined

  const numbers = lines.map((l) => ('number' in l ? l.number : ((l.value as number | null) ?? 0)))
  const totalOf = (numbers: number[]) => {
    let total = product ? 1 : 0
    lines.forEach(({ sign }, i) => {
      const n = numbers[i]!
      total = sign === '+' ? total + n : sign === '-' ? total - n : sign === '*' ? total * n : total / n
    })
    return average ? total / lines.length : total
  }
  const total = totalOf(numbers)
  // Divided by nothing: sameValue would take any number for infinity.
  if (!Number.isFinite(total) || !sameValue(goal, total)) return undefined

  const how = tree.type === 'ref' ? 'copy' : average ? 'average' : !product && lines.every((l) => l.sign === '+') ? 'added' : 'steps'
  /** What was in the file, for the lines that show something else while numbers are tried. */
  const before = lines.map((l, i) => {
    const own = 'ref' in l ? cellOf(book, l.ref)?.value : undefined
    return typeof own === 'number' && own !== numbers[i] ? own : undefined
  })
  const largest = Math.max(...[...numbers, ...before.map((n) => n ?? 0)].map(Math.abs))
  if ((how === 'added' || how === 'steps') && !product && lines.filter((l) => 'ref' in l).length > 1 && largest > 0)
    lines.forEach((line, i) => {
      if (!('ref' in line)) return
      line.share = Math.abs(numbers[i]!) / largest
      if (before[i] !== undefined) line.was = Math.abs(before[i]) / largest
    })
  return { how, lines, ...(how !== 'copy' && looksOff() && { rounded: true as const }) }

  /** Whether the numbers as they are shown do not give the total as it is shown. */
  function looksOff() {
    const end = asShown(book, goal as number, cell!.numFmt)
    const texts = lines.map((l, i) => ('number' in l ? { value: l.number } : l.value === null ? { value: 0 } : asShown(book, numbers[i]!, l.numFmt)))
    if (!end || texts.includes(undefined)) return false
    return !(Math.abs(totalOf(texts.map((t) => t!.value)) - end.value) <= 0.5 * end.step + 1e-9 * Math.max(1, Math.abs(end.value)))
  }
}

/** The one cell a formula only copies. */
function copied(book: RawBook, ref: CellRef): CellRef | undefined {
  const tree = treeOf(book, ref, cellOf(book, ref))
  return tree?.type === 'ref' && isSingle(tree.area) ? { sheet: tree.area.sheet, row: tree.area.r1, col: tree.area.c1 } : undefined
}

/**
 * Where a cell that only copies another one gets its number: the first cell that is not such a copy, or not one we
 * may step over. `via` are the copies stepped over, `start` first. None for a loop or a very long way.
 */
export function sourceOf(book: RawBook, start: CellRef, matched: (r: CellRef) => boolean): { area: Area; via: CellRef[] } | undefined {
  const via: CellRef[] = []
  const seen = new Set<string>()
  let at = start
  for (let next = copied(book, at); next && matched(at); next = copied(book, at)) {
    seen.add(JSON.stringify([at.sheet, at.row, at.col]))
    if (seen.has(JSON.stringify([next.sheet, next.row, next.col])) || via.length === MAX_STEPS) return undefined
    via.push(at)
    at = next
  }
  const { sheet, row, col } = at
  return via.length ? { area: { sheet, r1: row, c1: col, r2: row, c2: col }, via } : undefined
}
