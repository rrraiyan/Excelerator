// Reads the numbers a person types, writes them as their cell does, and says in which steps to change them.

/** With commas between the thousands, or between the lakhs, as in 1,25,000. */
const NUMBER = /^(?:(?:\d{1,3}(?:,\d{2,3})*,\d{3}|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

/** The largest number a cell of Excel takes. */
const LARGEST = 9.99999999999999e307
const within = (n: number) => Math.min(LARGEST, Math.max(-LARGEST, n))

/** What a typed text means, or undefined when that is not sure. In a percent cell, 12 is 12%. */
export function readNumber(text: string, percent: boolean): number | undefined {
  let rest = text.replace(/[\s\p{Sc}]/gu, '').replace(/^−/, '-')
  const brackets = /^\((.+)\)$/.exec(rest)
  const sign = brackets ? undefined : /^[+-]/.exec(rest)?.[0]
  rest = brackets ? brackets[1]! : rest.slice(sign ? 1 : 0)
  const share = percent || rest.endsWith('%')
  rest = rest.replace(/%$/, '')
  if (!NUMBER.test(rest)) return undefined
  const size = Number(rest.replaceAll(',', ''))
  const value = share ? size / 100 : size
  if (value > LARGEST) return undefined
  return clean(brackets || sign === '-' ? -value : value)
}

/** Without the dust of a calculation, such as in 0.30000000000000004. */
const clean = (n: number) => Number(n.toPrecision(15)) || 0
const scaled = (value: number, percent: boolean) => clean(percent ? value * 100 : value)

/** The digits behind the point of a number itself. */
export function digitsIn(value: number, percent: boolean) {
  const [digits, power = '0'] = String(Number(scaled(value, percent).toPrecision(12))).split('e')
  return Math.max(0, (digits!.split('.')[1]?.length ?? 0) - Number(power))
}

/** The digits behind the point that a cell shows, or those of the number itself where the text is not simply the number. */
export function digitsOf(text: string, value: number, percent: boolean) {
  const [first, second] = text.match(/\d[\d,]*(\.\d+)?|\.\d+/g) ?? []
  const shown = second === undefined ? first?.replaceAll(',', '') : undefined
  const digits = shown?.split('.')[1]?.length ?? 0
  const close = shown !== undefined && Math.abs(Number(shown) - Math.abs(scaled(value, percent))) <= 0.5000001 * 10 ** -digits
  return close ? digits : digitsIn(value, percent)
}

/** Most digits behind the point. A number that needs more, or has more than 21 before it, is written as in 1E-25. */
const MOST_DIGITS = 20

/** A number to try, with `digits` behind the point. */
export function written(value: number, digits: number, percent: boolean) {
  const size = scaled(value, percent)
  if (Math.abs(size) >= 1e21 || (digits > MOST_DIGITS && digitsIn(value, percent) > MOST_DIGITS)) return size.toExponential().toUpperCase() + (percent ? '%' : '')
  const places = Math.min(digits, MOST_DIGITS)
  const text = size.toLocaleString('en', { minimumFractionDigits: places, maximumFractionDigits: places })
  return (/[1-9]/.test(text) ? text : text.replace('-', '')) + (percent ? '%' : '')
}

/** What the slider covers, and the steps it takes. `value` is the number of the file. */
export type Scale = { value: number; low: number; high: number; step: number }

/** Undefined for a zero, and where a step of what the cell shows would be larger than the number. */
export function scaleOf(value: number, digits: number, percent: boolean): Scale | undefined {
  const unit = Number(`1e${-digits - (percent ? 2 : 0)}`)
  if (!value || unit > Math.abs(value)) return undefined
  // 1, 2 or 5 times a power of ten, whichever comes nearest to a hundredth of the way.
  const wanted = Math.abs(value) / 50
  const power = Math.floor(Math.log10(wanted))
  const distance = (step: number) => Math.abs(Math.log(step / wanted))
  const step = [1, 2, 5, 10].map((n) => Number(`${n}e${power}`)).reduce((a, b) => (distance(b) < distance(a) ? b : a))
  return { value, low: Math.min(0, clean(within(value * 2))), high: Math.max(0, clean(within(value * 2))), step: Math.max(step, unit) }
}

const DUST = 1e-9
/** The next step up or down. It stops at the number of the file on the way, and at 0. */
function next({ value, step }: Scale, from: number, way: 1 | -1) {
  const steps = from / step
  const to = clean(within((way > 0 ? Math.floor(steps + DUST) + 1 : Math.ceil(steps - DUST) - 1) * step))
  const passes = (stop: number) => (from - stop) * way < 0 && (to - stop) * way > 0
  if (passes(value)) return value
  // Only what was typed goes to the other side of 0.
  const back = way > 0 ? value < 0 : value > 0
  return back && (from === 0 || passes(0)) ? 0 : to
}
export const more = (scale: Scale, from: number) => next(scale, from, 1)
export const less = (scale: Scale, from: number) => next(scale, from, -1)

/** The step nearest to a place on the slider. */
export function near({ value, low, high, step }: Scale, place: number) {
  if (place <= low) return low
  if (place >= high) return high
  const to = clean(Math.round(place / step) * step)
  return Math.abs(to - value) < step / 2 ? value : Math.min(high, Math.max(low, to))
}
