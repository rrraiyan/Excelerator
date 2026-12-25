// Words that several screens share.
import { columnLetters } from '../package/refs'
import { type CellRef, type Overview, sheetTitle, type Trust } from '../types'

export type Sheet = Overview['sheets'][number]

export const count = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`
/** Such as "8 typed numbers", or "no typed numbers". */
export const countOrNo = (n: number, one: string) => (n ? count(n, one) : `no ${one}s`)
/** What a sheet holds, such as "1 typed number and 3 formulas". */
export const holds = ({ typed, formulas }: Pick<Sheet, 'typed' | 'formulas'>) => listed([...(typed ? [count(typed, 'typed number')] : []), ...(formulas ? [count(formulas, 'formula')] : [])]) || 'No numbers and no formulas'
export function listed(names: string[]) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
}
/** The first names of a long list, and how many more there are. */
export const listedUpTo = (names: string[], max: number) => (names.length > max ? listed([...names.slice(0, max), `${(names.length - max).toLocaleString('en')} more`]) : listed(names))
export const place = ({ sheet, row, col }: CellRef) => `${sheetTitle(sheet)}, cell ${columnLetters(col)}${row}`

/** The groups of sheets, in the order of the rail, where they stand below the pages. */
export const KINDS: [kind: Sheet['kind'], title: string, inRail: string][] = [
  ['result', 'Results', 'Sheets with results'],
  ['working', 'Working out', 'Sheets that work things out'],
  ['input', 'Typed in', 'Sheets with typed numbers'],
  // A sheet here may still feed a list of choices or a chart.
  ['alone', 'Other sheets', 'Other sheets'],
]

/** The state of one result, in words that stand on their own. */
const STATES: Record<Trust, string> = {
  matched: 'Same as Excel when we worked it out again',
  mismatch: 'We could not confirm this. You see the result from Excel.',
  random: 'May change by itself, because it uses random numbers or today’s date. We did not compare it.',
  nostored: 'The file holds no result for this.',
  unchecked: 'Not checked',
}
export const stated = (trust: Trust) => STATES[trust]

/** How many results have a state. `all` is the number of results. */
export function counted(trust: Trust, n: number, all: number) {
  const one = n === 1
  const results = count(n, 'result')
  return {
    matched: `${n.toLocaleString('en')} of ${count(all, 'result')} ${one ? 'is' : 'are'} the same as in Excel.`,
    mismatch: `We could not confirm ${results}. You see the ${one ? 'one' : 'ones'} from Excel.`,
    random: `${results} may change by ${one ? 'itself, because it uses' : 'themselves, because they use'} random numbers or today’s date. We did not compare ${one ? 'it' : 'them'}.`,
    nostored: `${results} ${one ? 'is' : 'are'} missing in the file.`,
    unchecked: `${results} ${one ? 'was' : 'were'} not checked.`,
  }[trust]
}

/** Said where a link between cells or sheets can be missing. */
export const UNSEEN = 'Something in this file picks its cells while it works, so a link may be missing here.'

/** The sheets that this one uses, and those that use it, in the order of the workbook. */
export function neighbours({ sheets, links }: Pick<Overview, 'sheets' | 'links'>, name: string) {
  const from = new Set(links.filter((l) => l.to === name).map((l) => l.from))
  const to = new Set(links.filter((l) => l.from === name).map((l) => l.to))
  const inOrder = (found: Set<string>) => sheets.flatMap((s) => (found.has(s.name) ? [s.name] : []))
  return { uses: inOrder(from), usedBy: inOrder(to) }
}

/** The sheet linked to the most others, or else the first of the results. */
export function mostLinked({ sheets, links, first }: Pick<Overview, 'sheets' | 'links' | 'first'>) {
  const tied = new Map(sheets.map((s) => [s.name, new Set<string>()]))
  for (const { from, to } of links) {
    tied.get(from)?.add(to)
    tied.get(to)?.add(from)
  }
  let best = first
  for (const [name, others] of tied) if (others.size > (tied.get(best ?? '')?.size ?? 0)) best = name
  return best
}

/** Whether what a cell shows is one of Excel's errors, such as #DIV/0! or #N/A. */
export const isErrorText = (text: string) => /^#(N\/A|[A-Z0-9_/]+[!?])$/.test(text)
