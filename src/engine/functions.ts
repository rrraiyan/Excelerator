// Functions we calculate ourselves because the engine's own version fails where Excel does not.
import type { CellValue } from 'formualizer'

const NOT_FOUND: CellValue = { kind: 'error', code: '#NUM!' }
/** How many rates were found the hard way, where Excel may give up. */
export let hardRates = 0

/** IRR(values, [guess]). The engine's own version gives up on heavy losses, such as a return of -51%. */
export function irr(values: CellValue, guess?: CellValue): CellValue {
  const cells = [values].flat(3) as CellValue[]
  // Errors arrive as text. Text, true or false, and empty cells are left out, as in Excel.
  const error = [...cells, guess].find((v) => typeof v === 'string' && /^#([A-Z0\/]+[!?]|N\/A|GETTING_DATA)$/.test(v))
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
