// Where the person is, and the browser's history of it.
import { useEffect, useRef, useState } from 'react'
import type { Area } from '../package/refs'
import { type CellRef, key } from '../types'
import type { Place } from './Cells'

/** A number of the path. `via` are the cells that only copy it, between the number before it and this one. */
export type Step = { area: Area; via?: CellRef[] }
/** The map is of a number, `root`, or of the sheets, of which `pick` is the chosen one. The path begins at `root`. `place` is where the grid is, and `mark` a cell to point out. */
export type Page = { at: 'summary' } | { at: 'map'; of: 'numbers' | 'sheets'; pick: string | undefined; root?: Step } | { at: 'try' } | { at: 'checks' } | { at: 'sheet'; sheet: string; place: Place; mark?: Area }
/** What is looked at. `trail` is the path to the open number, which comes last. `all` names the long lists shown whole. */
export type View = { page: Page; trail: Step[]; all: string[] }
/** One entry of the browser's history. `y` is how far down the page it was left. */
export type Entry = { n: number; y: number; view: View }

/** Tells the history entries of this load of the page from those left by an earlier one. */
const LOAD = String(Math.random())
let made = 0

export const single = ({ sheet, row, col }: CellRef): Area => ({ sheet, r1: row, c1: col, r2: row, c2: col })
export const isSingle = (a: Area) => a.r1 === a.r2 && a.c1 === a.c2
export const refOf = (a: Area): CellRef => ({ sheet: a.sheet, row: a.r1, col: a.c1 })
export const idOf = (a: Area) => (isSingle(a) ? key(refOf(a)) : JSON.stringify([a.sheet, a.r1, a.c1, a.r2, a.c2]))

const samePage = (a: Page, b: Page) => a.at === b.at && (a.at !== 'sheet' || b.at !== 'sheet' || a.sheet === b.sheet)
const pathOf = (trail: Step[]) => JSON.stringify(trail.map((s) => idOf(s.area)))
const markOf = (page: Page) => (page.at === 'sheet' && page.mark ? idOf(page.mark) : page.at === 'map' ? `${page.of} ${page.root ? idOf(page.root.area) : ''}` : '')

/** `narrow`: a number takes the place of the page. */
export function useViews(narrow: boolean) {
  const [entry, setEntry] = useState<Entry>()
  /** The same as `entry`, for what listens to the browser. */
  const current = useRef<Entry>(undefined)
  /** Tells the entries of this file from those of others. */
  const file = useRef('')
  /** The address that leads to this file, or to the first page. */
  const address = useRef('')
  /** Where the grid on the page is now. */
  const grid = useRef<Place>(undefined)
  /** The summary and the map as they were last left. */
  const summary = useRef<View>(undefined)
  const map = useRef<View>(undefined)

  function remember(view: View) {
    if (view.page.at === 'summary') summary.current = view
    if (view.page.at === 'map') map.current = view
  }

  function show(next: Entry | undefined) {
    current.current = next
    grid.current = undefined
    if (next) remember(next.view)
    setEntry(next)
  }
  const record = (method: 'pushState' | 'replaceState', entry: Entry) => history[method]({ key: file.current, entry }, '', address.current)

  /** Moves to another view, which the browser's Back button can leave. */
  function go(page: Page, trail: Step[] = []) {
    const now = current.current!
    const { view } = now
    const same = samePage(view.page, page)
    if (same && pathOf(view.trail) === pathOf(trail) && markOf(view.page) === markOf(page)) {
      window.scrollTo(0, 0)
      document.querySelector('h1')?.focus({ preventScroll: true })
      return
    }
    const left = view.page.at === 'sheet' && grid.current ? { ...view, page: { ...view.page, place: grid.current } } : view
    record('replaceState', { ...now, y: window.scrollY, view: left })
    const all = same ? view.all : page.at === 'map' ? (map.current?.all ?? []) : page.at === 'summary' ? (summary.current?.all ?? []) : []
    const next: Entry = { n: ++made, y: same && !narrow ? window.scrollY : 0, view: { page, trail, all } }
    record('pushState', next)
    show(next)
  }

  /** Changes something on the page without leaving it. */
  function change(changed: Partial<View>) {
    const now = current.current!
    const next = { ...now, view: { ...now.view, ...changed } }
    record('replaceState', next)
    current.current = next
    remember(next.view)
    setEntry(next)
  }

  /** A grid keeps its scroll place when the next view is of the same sheet. `reveal` then brings the cell into view. */
  function placeOn(sheet: string, row: number, col: number): Place {
    const page = current.current?.view.page
    return page?.at === 'sheet' && page.sheet === sheet && grid.current ? { row, col, top: grid.current.top, left: grid.current.left, reveal: true } : { row, col }
  }
  const openSheet = (sheet: string, trail: Step[] = [], mark?: Area) => {
    const area = trail.at(-1)?.area ?? mark
    go({ at: 'sheet', sheet, place: placeOn(sheet, area?.r1 ?? 1, area?.c1 ?? 1), ...(mark && { mark }) }, trail)
  }
  /** Walks to a path. A sheet page goes along to where the number is. */
  function walk(trail: Step[]) {
    const { page } = current.current!.view
    const last = trail.at(-1)
    if (page.at === 'sheet' && last) return openSheet(last.area.sheet, trail)
    go(page.at === 'sheet' ? { at: 'sheet', sheet: page.sheet, place: grid.current ?? page.place } : page, trail)
  }

  /** Starts anew with another file, or with none. */
  function reset(pick?: { sheet: string | undefined; link: string }) {
    summary.current = undefined
    if (!pick) return show(undefined)
    map.current = { page: { at: 'map', of: 'numbers', pick: pick.sheet }, trail: [], all: [] }
    file.current = `${LOAD}:${++made}`
    address.current = pick.link
    const first: Entry = { n: ++made, y: 0, view: { page: { at: 'summary' }, trail: [], all: [] } }
    record('replaceState', first)
    show(first)
  }

  useEffect(() => {
    history.scrollRestoration = 'manual'
    const moved = (e: PopStateEvent) => {
      if (!current.current) return
      const found = e.state as { key: string; entry: Entry } | null
      if (found?.key === file.current) return show(found.entry)
      // An entry of an earlier file has nothing that may be shown now.
      const next: Entry = { n: ++made, y: 0, view: { ...summary.current!, trail: [] } }
      record('replaceState', next)
      show(next)
    }
    window.addEventListener('popstate', moved)
    return () => window.removeEventListener('popstate', moved)
  }, [])

  /** Which view is shown, for what has waited. */
  const now = () => current.current?.n

  return { entry, now, grid, summary, map, go, change, openSheet, walk, reset }
}
export type Views = ReturnType<typeof useViews>
