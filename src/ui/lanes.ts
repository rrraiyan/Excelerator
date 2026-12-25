// The columns of the map of sheets, from typed numbers to results.
import type { Overview } from '../types'
import type { Sheet } from './words'

export type Lane = { kind: Sheet['kind']; sheets: Sheet[] }

/** Sheets that work things out stand to the right of those they use, as far as they do not use each other in a circle. */
export function lanesOf({ sheets, links }: Pick<Overview, 'sheets' | 'links'>): Lane[] {
  const working = sheets.filter((s) => s.kind === 'working')
  const names = new Set(working.map((s) => s.name))
  const uses = new Map(working.map((s) => [s.name, links.filter((l) => l.to === s.name && l.from !== s.name && names.has(l.from)).map((l) => l.from)]))
  const steps = new Map<string, number>()
  const open = new Set<string>()
  function step(name: string): number {
    const known = steps.get(name)
    if (known !== undefined) return known
    // In a circle, the one that was reached first goes first.
    if (open.has(name)) return -1
    open.add(name)
    const own = Math.max(-1, ...uses.get(name)!.map(step)) + 1
    open.delete(name)
    steps.set(name, own)
    return own
  }
  const columns: Sheet[][] = []
  for (const sheet of working) (columns[step(sheet.name)] ??= []).push(sheet)
  const of = (kind: Sheet['kind']): Lane => ({ kind, sheets: sheets.filter((s) => s.kind === kind) })
  return [of('input'), ...columns.map((sheets): Lane => ({ kind: 'working', sheets })), of('result'), of('alone')].filter((lane) => lane.sheets?.length)
}
