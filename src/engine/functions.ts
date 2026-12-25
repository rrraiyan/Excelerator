// Functions we calculate ourselves because the engine's own version fails where Excel does not.
import { isDateFormat } from '../analysis/format'
import type { CellValue } from 'formualizer'

const NOT_FOUND: CellValue = { kind: 'error', code: '#NUM!' }
const isError = (v: CellValue | undefined) => typeof v === 'string' && /^#([A-Z0\/]+[!?]|N\/A|GETTING_DATA)$/.test(v)
/** How many rates were found the hard way, where Excel may give up. */
export let hardRates = 0

/** IRR(values, [guess]). The engine's own version gives up on heavy losses, such as a return of -51%. */
export function irr(values: CellValue, guess?: CellValue): CellValue {
  const cells = [values].flat(3) as CellValue[]
  // Errors arrive as text. Text, true or false, and empty cells are left out, as in Excel.
  const error = [...cells, guess].find(isError)
  if (typeof error === 'string') return { kind: 'error', code: error }
  const flows = cells.filter((v): v is number => typeof v === 'number')
  // Zeros at the start do not change the rate, but they make every amount after them too small to calculate with.
  flows.splice(0, flows.findIndex((v) => v !== 0))
  if (!flows.some((v) => v > 0) || !flows.some((v) => v < 0)) return NOT_FOUND
  const start = guess === undefined || guess === null ? 0.1 : Number(guess)
  if (!(start > -1)) return Number.isNaN(start) ? { kind: 'error', code: '#VALUE!' } : NOT_FOUND

  const worth = (rate: number) => flows.reduceRight((sum, flow) => sum / (1 + rate) + flow, 0)
  const slope = (rate: number) => flows.reduce((sum, flow, i) => sum - (i * flow) / (1 + rate) ** (i + 1), 0)
  let rate = start
  for (let i = 0; i < 50; i++) {
    const next = rate - worth(rate) / slope(rate)
    if (!(next > -1) || !Number.isFinite(next)) break
    if (Math.abs(next - rate) <= 1e-13 * Math.max(1, Math.abs(next))) {
      // Excel stops at about this many steps, with #NUM!.
      if (i >= 20) hardRates++
      return next
    }
    rate = next
  }
  // Newton's method left the possible range: look for a change of sign on both sides of the guess, nearest first.
  const at = (step: number) => (1 + start) * Math.exp(step * 0.05) - 1
  for (let step = 0; step < 300; step++)
    for (const [from, to] of [[step, step + 1], [-step, -step - 1]] as const) {
      let [low, high] = [at(from), at(to)]
      const sign = Math.sign(worth(low))
      if (!sign) {
        hardRates++
        return low
      }
      if (sign === Math.sign(worth(high)) || !Number.isFinite(worth(high))) continue
      for (let i = 0; i < 200 && low !== high; i++) {
        const middle = (low + high) / 2
        if (middle === low || middle === high) break
        if (Math.sign(worth(middle)) === sign) low = middle
        else high = middle
      }
      hardRates++
      return low
    }
  return NOT_FOUND
}

type Matrix = number[][]
const WRONG: CellValue = { kind: 'error', code: '#VALUE!' }

/** The numbers of a block, or the error that Excel gives when it holds anything else. */
function matrix(value: CellValue): { rows: Matrix } | { error: CellValue } {
  const rows = (Array.isArray(value) ? value.map((row) => (Array.isArray(row) ? row : [row])) : [[value]]) as CellValue[][]
  const error = rows.flat().find(isError)
  if (typeof error === 'string') return { error: { kind: 'error', code: error } }
  return rows.flat().every((v) => typeof v === 'number') ? { rows: rows as Matrix } : { error: WRONG }
}

/** MMULT(array1, array2) */
export function mmult(first: CellValue, second: CellValue): CellValue {
  const [a, b] = [matrix(first), matrix(second)]
  if ('error' in a) return a.error
  if ('error' in b) return b.error
  if (a.rows[0]!.length !== b.rows.length) return WRONG
  return a.rows.map((row) => b.rows[0]!.map((_, col) => row.reduce((sum, v, i) => sum + v * b.rows[i]![col]!, 0)))
}

/** Clears the columns of a square block one by one, largest number first, and does the same to `beside`. Gives the determinant. */
function eliminate(rows: Matrix, beside: Matrix): number {
  let determinant = 1
  for (let col = 0; col < rows.length; col++) {
    let best = col
    for (let row = col + 1; row < rows.length; row++) if (Math.abs(rows[row]![col]!) > Math.abs(rows[best]![col]!)) best = row
    const pivot = rows[best]![col]!
    if (!pivot) return 0
    if (best !== col) {
      for (const m of [rows, beside]) [m[col], m[best]] = [m[best]!, m[col]!]
      determinant = -determinant
    }
    determinant *= pivot
    for (const m of [rows, beside]) m[col] = m[col]!.map((v) => v / pivot)
    for (let row = 0; row < rows.length; row++) {
      const times = rows[row]![col]!
      if (row !== col && times) for (const m of [rows, beside]) m[row] = m[row]!.map((v, i) => v - times * m[col]![i]!)
    }
  }
  return determinant
}

const square = (rows: Matrix) => rows.length === rows[0]!.length

/** MINVERSE(array) */
export function minverse(value: CellValue): CellValue {
  const m = matrix(value)
  if ('error' in m) return m.error
  if (!square(m.rows)) return WRONG
  const beside = m.rows.map((row, i) => row.map((_, j) => (i === j ? 1 : 0)))
  return eliminate([...m.rows], beside) ? beside : NOT_FOUND
}

/** MDETERM(array) */
export function mdeterm(value: CellValue): CellValue {
  const m = matrix(value)
  if ('error' in m) return m.error
  return square(m.rows) ? eliminate([...m.rows], m.rows.map(() => [])) : WRONG
}

/** Stands in for a text, because the engine takes one such as "Q1 2026" for a date and gives up. */
const ANY_TEXT = '\u{e000}'

/** TEXT(value, format), from the engine's own version, which knows what to do with numbers, dates from 1900 and plain texts. */
export function text(builtin: (value: CellValue, format: CellValue) => CellValue, date1904: boolean) {
  const result = (found: CellValue): CellValue => (isError(found) ? { kind: 'error', code: found as string } : found)
  return function own(value: CellValue, format: CellValue): CellValue {
    if (Array.isArray(value)) return value.map((v) => own(v as CellValue, format)) as CellValue
    const error = [value, format].find(isError)
    if (typeof error === 'string') return result(error)
    if (typeof value === 'number' && date1904 && isDateFormat(String(format))) return result(builtin(value + 1462, format))
    const found = typeof value === 'boolean' ? undefined : builtin(value, format)
    if (found !== undefined && !(typeof value === 'string' && isError(found))) return result(found)
    const shown = builtin(ANY_TEXT, format)
    return typeof shown === 'string' ? result(shown.replaceAll(ANY_TEXT, () => typeof value === 'boolean' ? String(value).toUpperCase() : String(value))) : WRONG
  }
}
