import { type CSSProperties, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { getPrefs, setPrefs, usePrefs, ZOOMS, zoomStep } from '../prefs'
import { type Area, columnLetters, parseArea } from '../package/refs'
import { type CellRef, type GridCell, key as keyOf, type Next, type Overview, sheetTitle, type Show } from '../types'
import { whyNot } from './answers'
import { CHUNK, EDGES, EXTRA, filledCols, HEAD_HEIGHT, isTried, KEPT, keptOf, MAX_HEIGHT, measurer, MIDDLE_GRID, NARROW_GRID, NARROWEST, PADDING, ROW, shared, TALL_ROW, WIDEST, WIDEST_MIDDLE, WIDEST_NARROW, widthsOf, WORDS, wordsOf } from './grid'
import { Icon } from './Icon'
import { ShowOnly, wordOf } from './Show'
import { isErrorText } from './words'
import { useWheel, Zoom } from './Zoom'

/** How much smaller a compact page is, as in styles/base.css. */
const COMPACT = 0.875

/** The selected cell, and how far the grid is scrolled, in pixels at the usual size. `reveal` asks for the cell to be brought into view. */
export type Place = { row: number; col: number; top?: number; left?: number; reveal?: boolean }

const span = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
const covers = (a: Area, sheet: string, row: number, col: number) => a.sheet === sheet && row >= a.r1 && row <= a.r2 && col >= a.c1 && col <= a.c2
const between = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high)

type Props = {
  overview: Overview
  sheet: Overview['sheets'][number]
  place: Place
  /** The open number, the cells its formula uses, and the cells of this sheet worth checking. */
  picked?: Area
  used: Area[]
  odd: CellRef[]
  /** Rises when other numbers are tried, and what was read before may be out of date. */
  tried: number
  onMove: (place: Place) => void
  rows: (sheet: string, from: number, to: number) => Promise<GridCell[]>
  next: (sheet: string, show: Show, from: { row: number; col: number }, back?: true) => Promise<Next>
  /** By their keys. */
  watched: ReadonlySet<string>
  /** Changes once the worker knows of them. */
  told: string
  /** The cells that stand out. All do when it is not set. */
  show: Show | undefined
  onShow: (show: Show | undefined) => void
  onOpen: (row: number, col: number) => void
}

/** A sheet as a grid, with only the rows and columns in view on the page. */
export function Cells({ overview, sheet, place, picked, used, odd, tried, onMove, rows, next, watched, told, show, onShow, onOpen }: Props) {
  const id = useId()
  const { zoom, compact } = usePrefs()
  const page = compact ? COMPACT : 1
  const z = zoom * page
  const scroller = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState({ row: place.row, col: place.col })
  /** The furthest cell gone to, which the grid has to reach. */
  const [far, setFar] = useState({ row: place.row, col: place.col })
  const [size, setSize] = useState<{ width: number; height: number }>()
  /** `top` is the scroll bar's place, and `offset` how far down the sheet that is. */
  const [at, setAt] = useState({ top: 0, offset: (place.top ?? 0) * z, left: (place.left ?? 0) * z })
  /** The same as `at`, for what runs before the next render. */
  const now = useRef(at)
  const move = (next: typeof at) => setAt((now.current = next))
  const [wrong, setWrong] = useState(false)
  const [failed, setFailed] = useState<string>()
  const [arrived, setArrived] = useState(0)

  const once = shared(overview)
  const states = !once && (overview.results.mismatch || overview.results.random || overview.results.unchecked)
  const height = (states || sheet.rough ? TALL_ROW : ROW) * z
  const headHeight = HEAD_HEIGHT * z
  const lastRow = Math.max(sheet.rows, 10, far.row)
  const lastCol = Math.max(sheet.cols, 8, far.col)
  /** Room for the longest row number, and no more, as a narrow page has little of it. */
  const head = (20 + String(lastRow).length * 9) * z
  const full = headHeight + lastRow * height
  const tall = Math.min(full, MAX_HEIGHT)
  const viewWidth = size?.width ?? 0
  const viewHeight = size?.height ?? 0
  const maxScroll = Math.max(0, tall - viewHeight)
  const maxOffset = Math.max(0, full - viewHeight)
  const scale = maxScroll ? maxOffset / maxScroll : 1
  const kept = keptOf(overview.sheets, sheet.name)
  const { chunks, widths } = kept
  // Rows left from an earlier try are not shown again. Those in view stay until the new ones are there.
  useState(() => {
    for (const [k, chunk] of chunks) if (chunk.tried !== tried) chunks.delete(k)
  })
  const widest = viewWidth / z < NARROW_GRID ? WIDEST_NARROW : viewWidth / z < MIDDLE_GRID ? WIDEST_MIDDLE : WIDEST
  /** Where each column starts, and after the last one where the sheet ends. */
  const starts = useMemo(() => {
    const starts = [0, head]
    for (let col = 1; col <= lastCol; col++) starts.push(starts[col]! + Math.min(widths?.get(col) ?? NARROWEST, widest) * z)
    return starts
  }, [widths, lastCol, head, widest, z])
  const leftOf = (col: number) => starts[col]!
  const widthOf = (col: number) => starts[col + 1]! - starts[col]!
  /** The column at this distance from the left. */
  function columnAt(x: number) {
    let low = 1
    let high = lastCol
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle]! <= x) low = middle
      else high = middle - 1
    }
    return low
  }
  /** Where the page last put the grid, to tell whether the person has scrolled since. */
  const put = useRef(at)
  const chosen = useRef(selected)
  chosen.current = selected

  function scrollTo(offset: number, left: number) {
    const element = scroller.current!
    element.scrollTop = offset / scale
    element.scrollLeft = left
    put.current = { top: element.scrollTop, offset, left: element.scrollLeft }
    move(put.current)
  }

  const goal = useRef<{ row: number; col: number; middle: boolean }>(undefined)
  /** Selects a cell and scrolls as little as brings it into view, or puts it in the middle. */
  function reveal(row: number, col: number, middle = false) {
    // The grid may have to grow before it can be scrolled that far.
    goal.current = { row, col, middle }
    setFar((far) => ({ row: Math.max(far.row, row), col: Math.max(far.col, col) }))
    setSelected({ row, col })
  }

  /** For the keys: the grid may reach below the window, and not every browser scrolls to what has the focus. */
  const toWindow = () => scroller.current!.scrollIntoView({ block: 'nearest' })

  useLayoutEffect(() => {
    const element = scroller.current!
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(element)
    return () => resized.disconnect()
  }, [])

  // The place the grid was left at, set once its size is known.
  const measured = !!size
  useLayoutEffect(() => {
    if (!measured) return
    scrollTo(at.offset, at.left)
    if (place.reveal || place.top === undefined) goal.current = { row: place.row, col: place.col, middle: place.top === undefined }
  }, [measured])

  // At another size the same cells stay in view.
  const sized = useRef(z)
  useLayoutEffect(() => {
    const by = z / sized.current
    sized.current = z
    if (measured && by !== 1) scrollTo(between(now.current.offset * by, 0, maxOffset), now.current.left * by)
  }, [z])
  const setZoom = (by: 1 | -1) => setPrefs({ zoom: zoomStep(getPrefs().zoom, by) })
  const turned = useRef(0)
  useWheel(scroller, (e) => {
    if (!e.ctrlKey) return
    e.preventDefault()
    turned.current += e.deltaY
    // A trackpad sends many small turns for one step.
    if (Math.abs(turned.current) < 40) return
    setZoom(turned.current > 0 ? -1 : 1)
    turned.current = 0
  })

  useLayoutEffect(() => {
    const wanted = goal.current
    if (!measured || !wanted) return
    goal.current = undefined
    const element = scroller.current!
    const axis = (start: number, length: number, view: number, now: number) => {
      if (wanted.middle) return start + length <= view ? 0 : start - (view - length) / 2
      return between(now, start + length - view, start)
    }
    const offset = axis((wanted.row - 1) * height, height, viewHeight - headHeight, now.current.offset)
    const left = axis(leftOf(wanted.col) - head, widthOf(wanted.col), viewWidth - head, element.scrollLeft)
    scrollTo(between(offset, 0, maxOffset), Math.max(0, left))
  })

  const measure = useRef<ReturnType<typeof measurer>>(undefined)
  if (!measure.current && scroller.current) measure.current = measurer(scroller.current, zoom, page)

  // From the rows at hand, whenever the grid has some and no widths yet: they may have arrived while it was away.
  useLayoutEffect(() => {
    if (!measured || kept.widths) return
    const widths = widthsOf([...chunks.values()].flatMap((chunk) => [...chunk.cells.values()]), once, sheet.cols, measurer(scroller.current!, zoom, page))
    if (!widths.size) return
    kept.widths = widths
    // The selected cell has moved with the columns. It is brought back, unless the person has scrolled away.
    if (now.current.top === put.current.top && now.current.left === put.current.left) goal.current = { ...chosen.current, middle: false }
    setArrived((n) => n + 1)
  }, [measured, arrived])

  useEffect(() => {
    onMove({ ...selected, top: at.offset / z, left: at.left / z })
  }, [selected, at])

  function scrolled() {
    const element = scroller.current!
    // The scroll that was just asked for has the exact place already; the bar only has a rounded one.
    const offset = Math.abs(element.scrollTop - now.current.top) < 1 ? now.current.offset : element.scrollTop >= maxScroll - 1 ? maxOffset : element.scrollTop * scale
    move({ top: element.scrollTop, offset, left: element.scrollLeft })
  }

  const shownRows = span(Math.max(1, Math.floor(at.offset / height) - EXTRA), Math.min(lastRow, Math.ceil((at.offset + viewHeight) / height) + EXTRA))
  const shownCols = span(columnAt(at.left), Math.min(lastCol, columnAt(at.left + viewWidth) + 1))

  const missing = measured && shownRows.length ? span(Math.floor((shownRows[0]! - 1) / CHUNK), Math.floor((Math.min(shownRows.at(-1)!, sheet.rows) - 1) / CHUNK)).filter((k) => chunks.get(k)?.tried !== tried) : []
  const reading = missing.some((k) => !chunks.has(k))
  const from = missing.length ? missing[0]! * CHUNK + 1 : 0
  const to = missing.length ? (missing.at(-1)! + 1) * CHUNK : 0

  useEffect(() => {
    if (!from) return
    let live = true
    rows(sheet.name, from, to).then(
      (found) => {
        const filled = filledCols(found)
        for (let k = (from - 1) / CHUNK; k < to / CHUNK; k++) chunks.set(k, { tried, cells: new Map(), filled })
        for (const cell of found) chunks.get(Math.floor((cell.row - 1) / CHUNK))!.cells.set(`${cell.row}:${cell.col}`, cell)
        // A tried number can need more room.
        const wider = kept.widths && scroller.current ? [...widthsOf(found.filter(isTried), once, sheet.cols, measurer(scroller.current, zoom, page))].filter(([col, width]) => width > (kept.widths!.get(col) ?? 0)) : []
        if (wider.length) kept.widths = new Map([...kept.widths!, ...wider])
        for (const k of chunks.keys()) if (chunks.size > KEPT) chunks.delete(k)
        setArrived((n) => n + 1)
      },
      // A newer ask replaces this one; anything else means that the file cannot be read any more.
      (error: Error) => live && error.name !== 'AbortError' && setFailed(whyNot(error, 'The rows could not be read. Open the file again.')),
    )
    return () => {
      live = false
    }
  }, [from, to, tried])

  function key(e: KeyboardEvent) {
    const { row, col } = selected
    const screen = Math.max(1, Math.floor((viewHeight - headHeight) / height) - 1)
    const moves: Record<string, [number, number]> = {
      ArrowUp: [row - 1, col],
      ArrowDown: [row + 1, col],
      ArrowLeft: [row, col - 1],
      ArrowRight: [row, col + 1],
      PageUp: [row - screen, col],
      PageDown: [row + screen, col],
      Home: e.ctrlKey ? [1, 1] : [row, 1],
      End: e.ctrlKey ? [Math.max(1, sheet.rows), Math.max(1, sheet.cols)] : [row, Math.max(1, sheet.cols)],
    }
    if (e.key === 'Enter') onOpen(row, col)
    else if (moves[e.key] && !e.altKey && !e.metaKey) reveal(between(moves[e.key]![0], 1, lastRow), between(moves[e.key]![1], 1, lastCol))
    else return
    toWindow()
    e.preventDefault()
  }

  function goTo(address: string) {
    const area = /^\$?[a-z]{1,3}\$?[1-9]\d*$/i.test(address) ? parseArea(sheet.name, address.toUpperCase()) : undefined
    setWrong(!area)
    if (!area) return
    reveal(area.r1, area.c1, true)
    scroller.current!.focus()
    toWindow()
  }

  // The cells that stand out
  const [last, setLast] = useState<Next & { for: string }>()
  const asked = `${show} ${tried} ${show === 'watched' ? told : ''}`
  const found = last?.for === asked ? last : undefined
  useEffect(() => {
    if (!show) return
    let live = true
    // How many there are. The grid stays where it is until the next one is asked for.
    next(sheet.name, show, { row: 0, col: 0 }).then(
      ({ total, partly }) => live && setLast({ total, ...(partly && { partly }), for: asked }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [asked])
  async function goOn(back?: true) {
    const { row, col } = chosen.current
    // Nobody chose the first cell of a sheet, so it is not passed over.
    const from = !back && !found?.nth && row === 1 && col === 1 ? { row, col: 0 } : { row, col }
    const one = await next(sheet.name, show!, from, back).catch(() => undefined)
    if (!one || !scroller.current) return
    setLast({ ...one, for: asked })
    if (one.row === undefined) return
    reveal(one.row, one.col!, false)
    toWindow()
  }
  function isAsked(row: number, col: number, cell: GridCell | undefined) {
    if (!cell) return false
    if (show === 'typed' || show === 'result') return cell.kind === show
    if (show === 'error') return cell.kind !== 'text' && !cell.unsure && isErrorText(cell.now ?? cell.text)
    if (show === 'changed') return cell.now !== undefined || !!cell.unsure
    return watched.has(keyOf({ sheet: sheet.name, row, col }))
  }

  const oddCells = new Set(odd.map((c) => `${c.row}:${c.col}`))
  /** What a cell is marked as, by the class it gets. The words are in the page, for screen readers and as the key. */
  function marksOf(row: number, col: number, cell: GridCell | undefined) {
    const at = (area: Area) => covers(area, sheet.name, row, col)
    if (show && !(picked && at(picked))) return []
    return [
      picked && at(picked) ? 'picked' : used.some(at) && 'used',
      oddCells.has(`${row}:${col}`) ? 'odd' : cell?.kind === 'typed' && 'typed',
    ].filter((mark) => mark !== false && mark !== undefined)
  }

  const active = shownRows.includes(selected.row) && shownCols.includes(selected.col) ? `${id}cell` : undefined

  return (
    <div className="cells">
      <div className="bar">
      <form
        className="row go-to"
        onSubmit={(e) => {
          e.preventDefault()
          goTo((new FormData(e.currentTarget).get('address') as string).trim())
        }}
      >
        <label>
          Go to cell <input name="address" size={8} placeholder="B120" autoComplete="off" />
        </label>
        <button>Go</button>
      </form>
      <ShowOnly value={show} onChange={onShow} />
      {show && !!found?.total && (
        <div className="zoom" role="group" aria-label={`${wordOf(show)}, one after the other`}>
          <button aria-label="The one before" title="The one before" onClick={() => void goOn(true)}>
            <Icon name="previous" />
          </button>
          <button aria-label="The next one" title="The next one" onClick={() => void goOn()}>
            <Icon name="next" />
          </button>
        </div>
      )}
      <Zoom scale={zoom} low={zoom <= ZOOMS[0]!} high={zoom >= ZOOMS.at(-1)!} onZoom={setZoom} onReset={() => setPrefs({ zoom: 1 })} />
      <p role="status" className="small muted">
        {wrong ? 'That is not a cell address. Try one like B120. ' : ''}
        {failed ?? (reading ? 'Reading the rows' : '')}
        {show && found && (found.nth ? `${found.nth.toLocaleString('en')} of ${found.total.toLocaleString('en')}` : found.total ? `${found.total.toLocaleString('en')} on this sheet` : 'None on this sheet')}
        {show && found?.partly && ', counting only the first rows'}
      </p>
      </div>
      {once && <p className="small">All results in this workbook: {WORDS[once]}.</p>}
      <div
        ref={scroller}
        className={show ? 'grid sifted' : 'grid'}
        role="grid"
        tabIndex={0}
        aria-label={`Cells of sheet ${sheetTitle(sheet.name)}`}
        aria-rowcount={lastRow + 1}
        aria-colcount={lastCol + 1}
        aria-activedescendant={active}
        // It fits in the window, below the search and the heading.
        style={{ height: `min(max(16rem, 100dvh - var(--taken, 15.5rem)), ${full + 18}px)`, '--zoom': zoom, '--z': z } as CSSProperties}
        onKeyDown={key}
        onScroll={scrolled}
      >
        <div role="presentation" className="sheet-area" style={{ height: tall, width: leftOf(lastCol + 1) }}>
          <div role="row" aria-rowindex={1} className="grid-head" style={{ height: headHeight }}>
            <div role="columnheader" aria-colindex={1} aria-label="Row" className="corner" style={{ width: head }} />
            {shownCols.map((col) => (
              <div key={col} role="columnheader" aria-colindex={col + 1} style={{ left: leftOf(col), width: widthOf(col) }}>
                {columnLetters(col)}
              </div>
            ))}
          </div>
          {shownRows.map((row) => {
            const chunk = chunks.get(Math.floor((row - 1) / CHUNK))
            const filled = chunk?.filled.get(row) ?? []
            // A text to the left of what is in view may still run into it.
            const before = filled.filter((col) => col < shownCols[0]!).at(-1)
            const cols = before !== undefined && !chunk!.cells.get(`${row}:${before}`)!.number ? [before, ...shownCols] : shownCols
            return (
              <div key={row} role="row" aria-rowindex={row + 1} className="grid-row" style={{ top: at.top + headHeight + (row - 1) * height - at.offset, height }}>
                <div role="rowheader" aria-colindex={1} style={{ width: head }}>
                  {row}
                </div>
                {cols.map((col) => {
                  const cell = chunk?.cells.get(`${row}:${col}`)
                  const here = row === selected.row && col === selected.col
                  const marks = marksOf(row, col, cell)
                  const words = cell && wordsOf(cell, once)
                  // A text runs over the empty cells to its right, up to the next filled one.
                  const until = filled.find((c) => c > col) ?? lastCol + 1
                  const spills = !!cell && !cell.number && until > col + 1
                  // A number is never shown in part.
                  const changed = !!cell && isTried(cell)
                  const cut = (text: string, small?: boolean) => !!cell?.number && !!measure.current && measure.current(text, small) > widthOf(col) / z - EDGES
                  const value = changed ? (cell.unsure ? undefined : cell.now || 'empty') : cell?.text
                  const hidden = value !== undefined && cut(value)
                  const run = spills ? { maxWidth: leftOf(until) - leftOf(col) - PADDING * z } : undefined
                  return (
                    <div
                      key={col}
                      role="gridcell"
                      id={here ? `${id}cell` : undefined}
                      aria-colindex={col + 1}
                      aria-selected={here}
                      aria-describedby={marks.length ? marks.map((mark) => `mark-${mark}`).join(' ') : undefined}
                      className={[spills ? 'spills' : cell?.number && 'number', show && cell && isAsked(row, col, cell) && 'hit', ...marks].filter(Boolean).join(' ') || undefined}
                      style={{ left: leftOf(col), width: widthOf(col) }}
                      onClick={() => {
                        setSelected({ row, col })
                        // The place that Back returns to is taken before this shows.
                        onMove({ row, col, top: at.offset / z, left: at.left / z })
                        onOpen(row, col)
                      }}
                    >
                      {changed && (
                        <>
                          <del className={cut(cell.text, true) ? 'vh' : undefined} style={run}>
                            <span className="vh">was </span>
                            {cell.text || 'empty'}
                          </del>{' '}
                        </>
                      )}
                      {cell && value !== undefined && (
                        <span className={hidden ? 'vh' : cell.trust === 'nostored' ? 'muted' : undefined} style={run}>
                          {value}
                        </span>
                      )}
                      {hidden && <span aria-hidden="true">####</span>}
                      {words && <small style={run}>{words}</small>}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
