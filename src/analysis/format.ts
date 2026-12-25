// Shows a stored value the way Excel shows it in an English workbook, or says that it cannot.
import type { Value } from '../types'

type Shown = { text: string; exact: boolean }

const TOKEN = /"[^"]*"|\\.|_.|\*.|\[[^\]]*\]|General|AM\/PM|y+|m+|d+|h+|s+|[#0?][#0?,]*(?:\.[#0?]*)?|\.[#0?]+|./giu
const COLOUR = /^\[(black|blue|cyan|green|magenta|red|white|yellow|color ?\d+)\]$/i
/** `[$£-809]` gives a currency sign and a language. */
const LOCALE = /^\[\$([^-\]]*)(?:-([0-9a-f]+))?\]$/i
/** Characters Excel shows without quotes. */
const PLAIN = /^[$\-+/():!^&'~{}<>= £€¥৳]$/
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function sections(numFmt: string) {
  const list: string[][] = [[]]
  for (const [token] of numFmt.matchAll(TOKEN))
    if (token === ';') list.push([])
    else if (!COLOUR.test(token)) list.at(-1)!.push(token)
  return list
}

/** What a token shows when it stands for itself. Undefined when it does not. */
function literal(token: string): string | undefined {
  if (token.startsWith('"')) return token.slice(1, -1)
  if (token.startsWith('\\')) return token.slice(1)
  // `_x` and `*x` only pad the cell.
  if (token.length === 2 && (token[0] === '_' || token[0] === '*')) return ''
  if (PLAIN.test(token)) return token
  return LOCALE.exec(token)?.[1] || undefined
}

const isDatePart = (token: string) => /^(y+|m+|d+|h+|s+|AM\/PM)$/i.test(token)
/** `[h]`, `[m]` and `[s]` count on past a day, an hour or a minute. */
const isElapsedPart = (token: string) => /^\[(h+|m+|s+)\]$/i.test(token)

export function isDateFormat(numFmt: string | undefined): boolean {
  return numFmt !== undefined && sections(numFmt)[0]!.some(isDatePart)
}

export function isPercentFormat(numFmt: string | undefined): boolean {
  return numFmt !== undefined && sections(numFmt)[0]!.includes('%')
}

/** Whether the format has one way for all numbers, and none of its own for those below zero. */
export const oneSection = (numFmt: string) => sections(numFmt).length === 1

/** `date`, `time`, or what marks other numbers apart, such as `=%`. Two numbers of one kind can stand in one range. The first section decides: the others only show the same number when it is negative or zero. */
export function formatKind(numFmt: string | undefined): string {
  const tokens = sections(numFmt ?? 'General')[0]!
  const parts = tokens.filter((t) => isDatePart(t) || isElapsedPart(t)).map((t) => t.toLowerCase())
  if (parts.length) {
    // An m beside hours or seconds means minutes.
    const day = parts.some((p, i) => p[0] === 'y' || p[0] === 'd' || (p[0] === 'm' && (p.length > 2 || !(/^\[?h/.test(parts[i - 1] ?? '') || /^\[?s/.test(parts[i + 1] ?? '')))))
    return day ? 'date' : 'time'
  }
  // `[$€-407]` counts as its sign, and `[$-409]` names only a language.
  return `=${tokens.map((t) => (t.startsWith('[$') ? t.slice(2, -1).split('-')[0] : (literal(t) ?? t))).join('').replace(/General|[#0?,.;_*()@ -]/gi, '')}`
}

function general(value: number): Shown {
  const short = String(Number(value.toPrecision(15)))
  // Excel's General shows at most 11 characters and rounds or uses powers of ten beyond that.
  return !short.includes('e') && short.replace('-', '').length <= 11 ? { text: short, exact: true } : { text: String(value), exact: false }
}

function number(value: number, list: string[][]): string | undefined {
  const own = value < 0 && list.length > 1 ? 1 : value === 0 && list.length > 2 ? 2 : 0
  const parts: (string | null)[] = []
  let digits: string | undefined
  let percents = 0
  let room = false
  for (const token of list[own]!) {
    if (/^\??[#0?,]*(\.[#0?]*)?$/.test(token) && /[#0?]/.test(token)) {
      // `??` alone only leaves room, as in the zero section of the accounting formats.
      if (/^\?+$/.test(token)) {
        room = true
        continue
      }
      if (digits !== undefined) return undefined
      digits = token
      parts.push(null)
    } else if (token === '%') {
      percents++
      parts.push('%')
    } else {
      const text = literal(token)
      if (text === undefined) return undefined
      parts.push(text)
    }
  }
  // Together with other digits it is a fraction or lined-up decimals.
  if (room && digits !== undefined) return undefined
  // On their own they still show digits, except in the zero section, where 0 leaves only room.
  if (room && own !== 2) return undefined
  let shown = ''
  let zero = false
  if (digits !== undefined) {
    const shape = /^([#0](?:[#0,]*[#0])?)?(?:\.(0*#*))?$/.exec(digits)
    if (!shape) return undefined
    const [, whole = '', decimals] = shape
    const places = decimals?.length ?? 0
    const size = Math.abs(value)
    if (size >= 1e15) return undefined
    // Excel keeps 15 digits and rounds halves up. Moving the point in the text avoids binary rounding.
    const [mantissa, exponent] = size.toExponential(14).split('e')
    const rounded = String(Math.round(Number(`${mantissa}e${Number(exponent) + places + 2 * percents}`)))
    if (rounded.includes('e')) return undefined
    zero = rounded === '0'
    const padded = rounded.padStart(places + 1, '0')
    let before = padded.slice(0, padded.length - places).replace(/^0+/, '').padStart(whole.split('0').length - 1, '0')
    if (whole.includes(',')) before = before.replace(/\B(?=(\d{3})+$)/g, ',')
    let after = padded.slice(padded.length - places)
    for (let i = places; i > (decimals?.split('0').length ?? 1) - 1 && after.endsWith('0'); i--) after = after.slice(0, -1)
    shown = before + (decimals === undefined ? '' : `.${after}`)
  }
  const minus = value < 0 && own === 0
  // Excel's choice between "0" and "-0" here has not been checked.
  if (minus && zero) return undefined
  return (minus ? '-' : '') + parts.map((p) => p ?? shown).join('').trim()
}

/** The date and time of a value. `names` are the parts of its format, in small letters. */
function moment(value: number, names: string[], date1904: boolean) {
  const timed = names.some((t) => t[0] === 'h' || t[0] === 's')
  const seconds = Math.round(value * 86400)
  const day = Math.floor(timed ? seconds / 86400 : Math.round(value * 86400000) / 86400000)
  const time = timed ? seconds - day * 86400 : 0
  // Excel counts a 29 February 1900 that never was, as day 60.
  const leap = !date1904 && day === 60
  const from = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, day < 60 ? 31 : 30)
  const when = new Date(from + day * 86400000)
  return { day, time, hour: Math.floor(time / 3600), when, month: leap ? 1 : when.getUTCMonth(), dayOfMonth: leap ? 29 : when.getUTCDate(), weekday: date1904 ? when.getUTCDay() : (day + 6) % 7 }
}
/** Whether the part at `i` is minutes: an m beside hours or seconds. */
const isMinute = (names: string[], i: number) => names[i]![0] === 'm' && names[i]!.length <= 2 && (names[i - 1]?.[0] === 'h' || names[i + 1]?.[0] === 's')

function date(value: number, list: string[][], date1904: boolean): string | undefined {
  if (list.slice(1).some((s) => s.join('') !== '@')) return undefined
  const tokens = list[0]!
  if (value < 0 || value >= 2958466) return undefined
  const names = tokens.filter(isDatePart).map((t) => t.toLowerCase())
  const { day, month, dayOfMonth, weekday, time, hour, when } = moment(value, names, date1904)
  const half = names.includes('am/pm')
  const pad = (n: number, length: number) => String(n).padStart(length === 2 ? 2 : 1, '0')

  let out = ''
  let part = -1
  for (const token of tokens) {
    if (!isDatePart(token)) {
      const language = LOCALE.exec(token)
      if (language && !language[1]) {
        // Other languages change the names of months and days.
        if (!['409', '809'].includes(language[2] ?? '')) return undefined
        continue
      }
      const text = token === ',' || token === '.' ? token : literal(token)
      if (text === undefined) return undefined
      out += text
      continue
    }
    const name = names[++part]!
    const length = name.length
    const minute = isMinute(names, part)
    // Excel shows day 0 of the 1900 system as "0 January 1900".
    if (day === 0 && !date1904 && !minute && 'ymd'.includes(name[0]!)) return undefined
    if (name === 'am/pm') out += hour < 12 ? 'AM' : 'PM'
    else if (name[0] === 'y' && (length === 2 || length === 4)) out += String(when.getUTCFullYear()).slice(-length)
    else if (name[0] === 'd' && length <= 4) out += length > 2 ? DAYS[weekday]!.slice(0, length === 3 ? 3 : undefined) : pad(dayOfMonth, length)
    else if (name[0] === 'h' && length <= 2) out += pad(half ? hour % 12 || 12 : hour, length)
    else if (name[0] === 's' && length <= 2) out += pad(time % 60, length)
    else if (minute) out += pad(Math.floor(time / 60) % 60, length)
    else if (name[0] === 'm' && length <= 4) out += length > 2 ? MONTHS[month]!.slice(0, length === 3 ? 3 : undefined) : pad(month + 1, length)
    else return undefined
  }
  return out
}

function words(value: string, list: string[][]): Shown {
  const section = list[3] ?? list.find((s) => s.includes('@'))
  if (!section) return { text: value, exact: true }
  const parts = section.map((t) => (t === '@' ? value : literal(t)))
  return parts.includes(undefined) ? { text: value, exact: false } : { text: parts.join(''), exact: true }
}

/** `exact` false means that `text` is the plain value, not what Excel shows. */
export function formatValue(value: Value, numFmt: string | undefined, date1904: boolean): Shown {
  if (value === null) return { text: '', exact: true }
  // A fourth section is for text, and Excel may apply it to TRUE and FALSE.
  if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE', exact: numFmt === undefined || sections(numFmt).length < 4 }
  if (typeof value === 'object') return { text: value.error, exact: true }
  const plain = numFmt === undefined || numFmt === 'General' || numFmt === '@'
  if (plain) return typeof value === 'string' ? { text: value, exact: true } : general(value)
  const list = sections(numFmt)
  // A condition such as [>=1000] changes which section applies.
  if (list.some((s) => s.some((t) => /^\[[<>=]/.test(t)))) return { text: String(value), exact: false }
  if (typeof value === 'string') return words(value, list)
  const text = isDateFormat(numFmt) ? date(value, list, date1904) : number(value, list)
  return text === undefined ? { text: String(value), exact: false } : { text, exact: true }
}

/** A number without a format of its own shows at most 10 digits, which is enough to recognise it. Its whole part is never cut. */
export function shown(book: { date1904: boolean }, value: Value, numFmt: string | undefined): { value: string; rough?: true } {
  if (typeof value === 'number' && (numFmt === undefined || numFmt === 'General' || numFmt === '@')) return { value: String(Number(value.toPrecision(Math.max(10, String(Math.trunc(Math.abs(value))).length)))) }
  const { text, exact } = formatValue(value, numFmt, book.date1904)
  return { value: text, ...(!exact && { rough: true }) }
}

/** The parts of a date or a time from the year down to the second, and which of them its format shows. */
function clock(value: number, numFmt: string, date1904: boolean) {
  const names = sections(numFmt)[0]!.filter(isDatePart).map((t) => t.toLowerCase())
  const { when, month, dayOfMonth, time, hour } = moment(value, names, date1904)
  // The name of a weekday puts nothing in order.
  const shows = new Set(names.flatMap((name, i) => (name === 'am/pm' || (name[0] === 'd' && name.length > 2) ? [] : ['ymdhis'.indexOf(isMinute(names, i) ? 'i' : name[0]!)])))
  return { parts: [when.getUTCFullYear(), month, dayOfMonth, hour, Math.floor(time / 60) % 60, time % 60], shows, first: Math.min(...shows) }
}

/** The number that the text of a value can be read as. One without digits stands for zero. A point after letters is theirs, as in Rs.500, and so is the hyphen of INV-0001. */
function readAs(text: string, value: number) {
  const digits = /(?:\d[\d,]*(?:\.\d+)?|(?<!\p{L})\.\d+)(?:e[+-]?\d+)?/iu.exec(text)
  if (!digits) return 0
  const minus = (value < 0 ? /[-(]/ : /(?<!\p{L})[-(]/u).test(text.slice(0, digits.index))
  return Number(digits[0].replaceAll(',', '')) * (minus ? -1 : 1)
}

/** Whether a number below zero is shown without anything that says so. */
export const hidesMinus = (book: { date1904: boolean }, value: number, numFmt: string | undefined) => value < 0 && readAs(shown(book, value, numFmt).value, value) > 0

/** Whether a reader sees the second of two numbers of one kind as the larger one, and nothing between them can look larger or smaller. */
export function readsUp(book: { date1904: boolean }, [min, minFmt]: [number, string | undefined], [max, maxFmt]: [number, string | undefined]): boolean {
  const [from, to] = [shown(book, min, minFmt), shown(book, max, maxFmt)]
  if (!['date', 'time'].includes(formatKind(minFmt))) {
    const [low, high] = [readAs(from.value, min), readAs(to.value, max)]
    return low < high
  }
  // Without their formats, both are plain numbers.
  if (from.rough || to.rough) return !!from.rough && !!to.rough
  const [a, b] = [clock(min, minFmt!, book.date1904), clock(max, maxFmt!, book.date1904)]
  // A date can leave out its year beside one that has it. Else both begin with the same part.
  if (a.first !== b.first && Math.max(a.first, b.first) > 1) return false
  // What one of them does not show, such as the hour of 43:12, is the same for both.
  if (a.parts.some((part, i) => i < Math.max(a.first, b.first) && part !== b.parts[i])) return false
  const apart = a.parts.findIndex((part, i) => a.shows.has(i) && b.shows.has(i) && part !== b.parts[i])
  return apart >= 0 && a.parts[apart]! < b.parts[apart]!
}

/** The number as its text has it, and the size of its last digit. Only for a plain number, an amount of money and a percentage, and not when the format could not be followed. */
export function asShown(book: { date1904: boolean }, value: number, numFmt: string | undefined): { value: number; step: number } | undefined {
  if (!/^=(%|\p{Sc}|[A-Z]{3})?$/u.test(formatKind(numFmt))) return undefined
  const { value: text, rough } = shown(book, value, numFmt)
  if (rough) return undefined
  if (text.includes('e')) return { value: Number(text), step: 0 }
  const digits = text.replace(/[^\d.]/g, '')
  if (!/\d/.test(digits)) return value === 0 ? { value: 0, step: 0 } : undefined
  const unit = isPercentFormat(numFmt) ? 0.01 : 1
  return { value: Math.sign(value) * Number(digits) * unit, step: unit * 10 ** -(digits.split('.')[1]?.length ?? 0) }
}

/** The file a link leads to, without its folders. Empty when the workbook gives no file, only the name of its own part. */
export function linkName(link: string): string {
  if (/^xl\/externalLinks\//i.test(link)) return ''
  return (/^https?:/i.test(link) ? link.replace(/(?<=\.(?:xlsx|xlsm|xlsb|xls|xltx|xltm|csv|ods|aspx))[?#].*/is, '') : link).split(/[\\/]/).at(-1)!
}

/** A cell, block or name, with or without its sheet. */
const REFERENCE = String.raw`(?:(?:'(?:[^']|'')+'|[\p{L}\p{M}\p{N}_.\[\]]+)!)?\$?[\p{L}_\\][\p{L}\p{M}\p{N}_.]*(?:\$?\d+)?(?::\$?[A-Za-z]{1,3}(?:\$?\d+)?)?`
/** A column's name between its brackets, where `'` makes the next sign part of the name. */
const COLUMN = String.raw`(?:[^\[\]']|'.)+`
/** Quoted text comes first so that nothing inside it is changed. */
const STORED = new RegExp(
  [
    String.raw`(?<text>"(?:[^"]|"")*")`,
    // The formula's own row of a table.
    String.raw`\[\[#This Row\],\s*\[(?<first>${COLUMN})\](?::\[(?<last>${COLUMN})\])?\]`,
    String.raw`_xlfn\.(?<call>ANCHORARRAY|SINGLE)\((?<of>${REFERENCE})\)`,
    // Around anything longer than a reference they stay as they are, prefix and all.
    String.raw`(?<kept>_xlfn\.(?:ANCHORARRAY|SINGLE)(?=\())`,
    String.raw`(?<sheet>'(?:[^']|'')*'!)`,
    String.raw`(?<![\p{L}\p{N}])(?<prefix>_(?:xlfn|xlws|xlpm)\.)`,
    String.raw`(?<![\p{L}\p{M}\p{N}_.\]\\])\[(?<link>[1-9]\d*)\](?<on>[\p{L}\p{M}\p{N}_.\u200c\u200d]+(?::[\p{L}\p{M}\p{N}_.\u200c\u200d]+)?)!`,
  ].join('|'),
  'giu',
)

/** The formula as Excel's formula bar has it, which is not quite how the file stores it. For showing only. */
export function shownFormula(formula: string, links: string[]): string {
  const file = (n: string) => {
    const name = linkName(links[Number(n) - 1] ?? '')
    return /[[\]]/.test(name) ? '' : name
  }
  return formula.replace(STORED, (match: string, ...found: unknown[]) => {
    const { text, first, last, call, of, kept, sheet, prefix, link, on } = found.at(-1) as Record<string, string | undefined>
    if (text !== undefined || kept !== undefined) return match
    if (first !== undefined) {
      if (last !== undefined) return `[@[${first}]:[${last}]]`
      // Excel keeps the brackets round a name with a space or a sign in it.
      return /^[\p{L}\p{M}\p{N}_]+$/u.test(first) ? `[@${first}]` : `[@[${first}]]`
    }
    if (call !== undefined) return call.toUpperCase() === 'SINGLE' ? `@${shownFormula(of!, links)}` : `${shownFormula(of!, links)}#`
    if (prefix !== undefined) return ''
    if (sheet !== undefined)
      return sheet.replace(/^'\[([1-9]\d*)\]/, (start, n: string) => {
        const name = file(n)
        return name ? `'[${name.replaceAll("'", "''")}]` : start
      })
    const name = file(link!)
    if (!name) return match
    // Excel puts quotes round a name with a space or a sign in it.
    return /^[\p{L}\p{M}\p{N}_.]+$/u.test(name) ? `[${name}]${on}!` : `'[${name.replaceAll("'", "''")}]${on}'!`
  })
}
