// What the tour can show in this file: a result, and the way from it to a typed number that can be tried.
import type { CellRef, Edit, Explained, GridCell, Listed, Overview, Tried } from '../types'
import type { Area } from '../package/refs'
import { idOf, isSingle, refOf, single, type Step } from './views'

export type Client = {
  cell: (ref: CellRef) => Promise<Explained>
  area: (sheet: string, area: Area) => Promise<Listed>
  rows: (sheet: string, from: number, to: number) => Promise<GridCell[]>
  try: (edits: Edit[], of?: CellRef) => Promise<Tried>
}
/** A path to a typed number. `value` is there when other numbers can be tried in its place. */
type Way = { trail: Step[]; name: string; value?: number }
/** Best is one with a slider, which a zero does not have. */
const worth = (way: Way | undefined) => (!way ? 0 : way.value ? 3 : way.value === 0 ? 2 : 1)
export type TourStep = 'result' | 'follow' | 'try' | 'checks'
/** No steps: there is no tour. `result` is the one to begin with, and `typed` the number to try. */
export type Plan = { steps: TourStep[]; result?: { step: Step; name: string }; typed?: Way }

/** Lines followed on the way to a typed number. */
const LONGEST = 8
/** Cells looked at, and the time in milliseconds, before the way counts as not found. */
const MOST = 60
const LIMIT = 1000
/** Where there are no main results: sheets looked at, and typed numbers on each. */
const SHEETS = 5
const NUMBERS = 10

type Budget = { left: number; until: number }
const budget = (): Budget => ({ left: MOST, until: performance.now() + LIMIT })
const spent = (b: Budget) => b.left-- <= 0 || performance.now() > b.until

/** The first way from the end of a path to a typed number, the best one there is. */
export async function wayFrom(client: Client, start: Step[], limit = budget()): Promise<Way | undefined> {
  const seen = new Set<string>()
  let other: Way | undefined
  async function follow(trail: Step[]): Promise<Way | undefined> {
    const { area } = trail.at(-1)!
    if (seen.has(idOf(area)) || spent(limit)) return undefined
    seen.add(idOf(area))
    let next: Step[]
    if (isSingle(area)) {
      const { kind, number, name, steps, parts, tryable } = await client.cell(refOf(area))
      if (kind === 'typed' && number) {
        const way = { trail, name, ...(tryable && { value: tryable.value }) }
        if (way.value) return way
        if (worth(way) > worth(other)) other = way
        return undefined
      }
      next = steps ? steps.lines.flatMap((line) => ('number' in line ? [] : [line.source ?? { area: line.area }])) : parts.map((part) => ({ area: part.area }))
    } else next = (await client.area(area.sheet, area)).cells.map((cell) => ({ area: cell.area }))
    if (trail.length > start.length + LONGEST - 1) return undefined
    for (const step of next) {
      const way = await follow([...trail, step])
      if (way) return way
    }
    return undefined
  }
  return (await follow(start)) ?? other
}

/** A typed number that changes something, for a file in which no result stands out. */
async function anyTyped(client: Client, { sheets, tour }: Overview, limit: Budget): Promise<Way | undefined> {
  for (const name of tour.filter((name) => sheets.some((s) => s.name === name && s.typed > 0 && !s.hidden)).slice(0, SHEETS)) {
    const typed = (await client.rows(name, 1, 100)).filter((c) => c.kind === 'typed' && c.number)
    for (const { row, col } of typed.slice(0, NUMBERS)) {
      if (spent(limit)) return undefined
      const ref = { sheet: name, row, col }
      const cell = await client.cell(ref)
      // Why it cannot be tried is the same for every number.
      if (cell.untried) return undefined
      if (!cell.tryable?.value) continue
      const tried = await client.try([], ref)
      if ('targets' in tried && tried.targets.length) return { trail: [{ area: single(ref) }], name: cell.name, value: cell.tryable.value }
    }
  }
  return undefined
}

/** The tour is an extra: what fails or takes too long here only makes it shorter. Cancel, or another file, still ends it. */
function ifFound(way: Promise<Way | undefined>, { until }: Budget) {
  const late = new Promise<undefined>((done) => setTimeout(() => done(undefined), Math.max(0, until - performance.now())))
  return Promise.race([way, late]).catch((error: Error) => {
    if (error.name === 'AbortError') throw error
    return undefined
  })
}

export async function planTour(client: Client, overview: Overview): Promise<Plan> {
  const main = overview.main ?? []
  let result: Plan['result']
  let typed: Way | undefined
  const limit = budget()
  // A very large file has none, and nothing can be tried in it.
  if (main.length) {
    for (const { ref, name } of main) {
      const step = { area: single(ref) }
      const way = await ifFound(wayFrom(client, [step], limit), limit)
      if (!way || worth(way) <= worth(typed)) continue
      typed = way
      result = { step, name }
      if (way.value) break
    }
    result ??= { step: { area: single(main[0]!.ref) }, name: main[0]!.name }
  } else if (overview.main) typed = await ifFound(anyTyped(client, overview, limit), limit)
  const steps: TourStep[] = [...(result ? ['result' as const] : []), ...(result && typed ? ['follow' as const] : []), ...(typed?.value !== undefined ? ['try' as const] : []), 'checks']
  return steps.length < 2 ? { steps: [] } : { steps, ...(result && { result }), ...(typed && { typed }) }
}
