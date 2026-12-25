import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Saved } from '../store'
import { DETAILS, MENU, setPrefs, usePrefs } from '../prefs'
import { type CellRef, type Found, type Input, key, type MainResult, type Moves, type Next, type Only, type Overview, sheetTitle, type Show } from '../types'
import { useAnswers, useMoves, useNames } from './answers'
import { Cells } from './Cells'
import { Checks } from './Checks'
import { Finder } from './Finder'
import { Handle } from './Handle'
import { Icon } from './Icon'
import { MapPage } from './MapPage'
import { Note } from './Note'
import { Num } from './Num'
import { useMedia } from './media'
import { Panel } from './Panel'
import { Rail } from './Rail'
import { SheetPage } from './SheetPage'
import { Summary } from './Summary'
import { Tabs } from './Tabs'
import { Tour } from './Tour'
import { useTries } from './tries'
import { Quick, TryingBar } from './TryIt'
import { TryPage } from './TryPage'
import { useTour } from './useTour'
import { type Entry, idOf, isSingle, type Page, refOf, single, type Step, type View, type Views } from './views'
import { markFor, watchedIn } from './watch'
import type { Client, Plan } from './way'

type Props = {
  name: string
  overview: Overview
  /** What the tour can show. */
  plan: Plan
  /** Typed numbers that move a main result. */
  inputs: Input[]
  /** The file is the example that comes with the app. */
  example: boolean
  /** The tour is not offered by itself any more. */
  toured: boolean
  onToured: () => void
  entry: Entry
  views: Views
  narrow: boolean
  /** Rises when names change. */
  version: number
  saved: Saved
  /** Whether the device did not keep the note of this sheet or number. */
  isUnsaved: (id: string) => boolean
  client: Client & { find: (text: string, only?: Only) => Promise<Found>; moves: (ref: CellRef, near?: true) => Promise<Moves | null>; next: (sheet: string, show: Show, from: { row: number; col: number }, back?: true) => Promise<Next>; inputs: () => Promise<Input[]> }
  /** False when the device did not keep it. */
  onKeep: (kind: keyof Saved, id: string, text: string) => boolean
  onRename: (ref: CellRef, name: string) => Promise<boolean>
  /** The main results while numbers are tried. Undefined when what was said of a try no longer holds. */
  onMain: (main: MainResult[] | null | undefined) => void
  onForget: () => boolean
  onOtherFile: () => void
}

/** An open workbook: its sheets on the left, a page in the middle and the open number on the right. */
export function Workspace({ name, overview, plan, inputs: known, example, toured, onToured, entry, views, narrow, version, saved, isUnsaved, client, onKeep, onRename, onMain, onForget, onOtherFile }: Props) {
  const { n, y, view } = entry
  const { page, trail, all } = view
  const { sheets, things } = overview
  const root = useRef<HTMLDivElement>(null)
  const last = trail.at(-1)
  /** The open number that can be tried. */
  const [tryable, setTryable] = useState<CellRef>()
  const main = overview.main ?? []
  const watch = watchedIn(saved.watched, main)
  const [inputs, setInputs] = useState(known)
  useEffect(() => {
    if (!version) return
    let live = true
    client.inputs().then(
      (list) => live && setInputs(list.filter((input) => input.toResult)),
      // The page says it when the worker is gone.
      () => {},
    )
    return () => {
      live = false
    }
  }, [version])
  const [picked, setPicked] = useState<string>()
  /** The number that can be tried beside the results, while none is open. */
  const quick = page.at === 'summary' && !last ? (inputs.find((input) => idOf(input.area) === picked) ?? inputs[0]) : undefined
  const tries = useTries(client.try, last ? tryable : quick && refOf(quick.area), watch, version, onMain)
  const { answers, failed } = useAnswers(client, sheets, trail, n, version, tries.done)
  const answer = last && answers.get(idOf(last.area))
  const open = last && isSingle(last.area) ? refOf(last.area) : undefined
  useEffect(() => {
    setTryable(answer?.cell?.tryable && open)
  }, [last && idOf(last.area), !!answer?.cell?.tryable])
  const toTry = plan.typed && refOf(plan.typed.trail.at(-1)!.area)
  const names = useNames(client.cell, [...[...tries.edits.values()].map((t) => t.ref), ...(toTry && !tries.edits.has(key(toTry)) ? [toTry] : [])], version)
  /** The number is there instead of the page. The map stays, as it is about the number. */
  const alone = narrow && !!last && page.at !== 'map'
  /** For which number what it moves is asked for. Each number begins with what it is made of. */
  const [moving, setMoving] = useState<string>()
  const show = !!last && moving === idOf(last.area) ? 'moves' : 'made'
  const moves = useMoves(client.moves, show === 'moves' ? open : undefined, `${version} ${tries.done} ${watch.length}`)
  const setWatch = (id: string, on: boolean) => onKeep('watched', id, markFor(id, on, main))
  const ready = !alone || !!answer

  /** Which cells stand out on the sheets. */
  const [only, setOnly] = useState<Show>()
  const [seen, setSeen] = useState(new Set<string>())
  const sheetName = page.at === 'sheet' ? page.sheet : undefined
  useEffect(() => {
    if (sheetName !== undefined) setSeen((seen) => new Set(seen).add(sheetName))
  }, [sheetName])

  const prefs = usePrefs()
  /** The page fills the window. */
  const [filled, setFull] = useState(false)
  function fill(on: boolean) {
    setFull(on)
    // Without the bars of the browser too, where it allows that.
    if (on) void document.documentElement.requestFullscreen?.().catch(() => {})
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }
  useEffect(() => {
    // The browser's own way out is Escape, which the page does not hear.
    const changed = () => !document.fullscreenElement && setFull(false)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  useEffect(() => {
    if (!filled) return
    const pressed = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && fill(false)
    document.addEventListener('keydown', pressed)
    return () => document.removeEventListener('keydown', pressed)
  }, [filled])
  // The button that was pressed is gone, and the one that undoes it takes the focus.
  useEffect(() => {
    // What is only hidden keeps the focus for a moment.
    if (document.activeElement === document.body || document.activeElement?.closest('.tools')) root.current!.querySelector<HTMLElement>(filled ? '.leave' : '.tool.fill')?.focus()
  }, [filled])
  useEffect(() => {
    if (document.activeElement === document.body) root.current!.querySelector<HTMLElement>(prefs.details ? '.strip button' : '.panel .fold')?.focus()
  }, [prefs.details])
  useEffect(() => {
    document.documentElement.classList.toggle('compact', prefs.compact)
    return () => document.documentElement.classList.remove('compact')
  }, [prefs.compact])

  /** The view before this one. */
  const before = useRef<View>(undefined)
  // What had the focus is gone, so it goes to the new heading, or back to the grid when a number on it was closed.
  useEffect(() => {
    const from = before.current
    before.current = view
    const closed = !last && !!from?.trail.length && page.at === 'sheet' && from.page.at === 'sheet' && from.page.sheet === page.sheet && !page.mark
    // "Do it for me" keeps the focus, for the step after this one.
    if (document.activeElement?.closest('.coach')) return
    // On the map the keyboard stays with the box that was pressed.
    if (document.activeElement?.closest('.board')) return
    const stays = closed || (last && strip && page.at === 'sheet')
    const goal = root.current!.querySelector<HTMLElement>(stays ? '.grid' : last && !strip ? '.now :is(h1, h2)' : 'h1')
    goal?.focus({ preventScroll: true })
    // The page was away while the number filled it, and starts at its top again.
    if (closed && narrow && !y) goal!.scrollIntoView({ block: 'nearest' })
  }, [n])
  // A number that fills the page arrives later, and the page has its height then.
  useLayoutEffect(() => {
    if (ready) window.scrollTo(0, y)
  }, [n, ready])

  /** The open number names the one that is tried, and says why a try was refused. */
  const said = tries.clearing ? tries.shown : tries.edits
  /** For when the button that had the focus is gone. */
  const focusPage = () => root.current!.querySelector<HTMLElement>(alone ? '.now h1' : 'main h1')?.focus({ preventScroll: true })

  /** The other pages are behind the Menu button. The same width is in styles/frame.css. */
  const small = useMedia('(max-width: 860px)')
  /** The tour with the names its numbers have now. */
  const live: Plan = {
    ...plan,
    ...(plan.result && { result: { ...plan.result, name: overview.main?.find((r) => key(r.ref) === idOf(plan.result!.step.area))?.name ?? plan.result.name } }),
    ...(plan.typed && { typed: { ...plan.typed, name: names.get(key(toTry!)) ?? plan.typed.name } }),
  }
  const tour = useTour({ plan: live, client, views, tries, trail, cell: answer?.cell, checking: page.at === 'checks', found: things.length > 0, menu: small })
  /** The sides folded to strips, and the page alone. The tour needs all of it. */
  const full = filled && !tour.running
  const shut = !small && !full && prefs.menu && !tour.running
  const strip = !!last && !narrow && prefs.details && !tour.running
  /** Whether numbers were tried already when this view was opened. The page then says so at its top. */
  const came = useRef({ n, trying: false })
  if (came.current.n !== n) came.current = { n, trying: said.size > 0 }
  else if (!said.size) came.current.trying = false
  /** The watched numbers are on the page, and not folded away. */
  const listed = page.at === 'summary' && prefs.cards['results'] !== false && prefs.cards['watching'] !== false
  /** The number whose controls are on the page. */
  const beside = last ? (!strip && answer?.cell?.tryable ? tryable : undefined) : quick && !came.current.trying && prefs.cards['quick'] !== false ? refOf(quick.area) : undefined
  const saidBeside = !!beside && (said.size === 0 || (said.size === 1 && said.has(key(beside))))
  const offered = !tour.running && !toured && plan.steps.length > 0 && page.at === 'summary' && !last

  /** The number is in the middle of the map, or else opens beside the page. */
  const openNumber = (step: Step) => (page.at === 'map' ? views.go({ ...page, of: 'numbers', root: step }, [step]) : views.walk([step]))
  const showAll = (list: string) => views.change({ all: [...all, list] })
  /** To the map of the open number, or else of the first result. */
  function toMap() {
    const before = views.map.current!
    const step = last ?? (main[0] && { area: single(main[0].ref) })
    const page = before.page as Extract<Page, { at: 'map' }>
    // Without another number open, the map is as it was left.
    if (!last && page.root) return views.go(page, before.trail)
    views.go({ ...page, of: 'numbers', ...(step && { root: step }) }, step ? [step] : [])
  }
  const left = things.filter((c) => !Object.hasOwn(saved.looked, c.id))

  function middle() {
    if (page.at === 'summary')
      return (
        <Summary
          name={name}
          overview={overview}
          view={view}
          watched={tries.watched.filter((t) => !main.some((r) => key(r.ref) === idOf(t.area)))}
          left={left}
          quick={
            quick && (
              <Quick
                inputs={inputs}
                picked={quick}
                onPick={setPicked}
                tries={tries}
                read={client.cell}
                version={version}
                beside={listed}
                onAll={() => {
                  setMoving(idOf(quick.area))
                  views.walk([{ area: quick.area }])
                }}
              />
            )
          }
          read={client.cell}
          state={`${version} ${tries.done}`}
          onNumber={(step) => views.walk([step])}
          onSheet={(sheet) => views.openSheet(sheet)}
          onChecks={() => views.go({ at: 'checks' })}
          onAll={showAll}
          onMap={toMap}
          onTry={() => views.go({ at: 'try' })}
          onForget={onForget}
          aim={tour.result}
          onTour={tour.running || offered || !plan.steps.length ? undefined : tour.start}
        />
      )
    if (page.at === 'map')
      return (
        <MapPage
          overview={overview}
          of={page.of}
          pick={page.pick}
          all={all}
          client={client}
          root={page.root}
          trail={trail}
          state={`${version} ${tries.done}`}
          watched={new Set(watch.map(key))}
          onWalk={views.walk}
          onRoot={openNumber}
          onOf={(of) => views.change({ page: { ...page, of } })}
          onPick={(sheet) => views.change({ page: { ...page, pick: sheet } })}
          onAll={showAll}
          onSheet={(sheet) => views.openSheet(sheet)}
        />
      )
    if (page.at === 'try')
      return <TryPage overview={overview} inputs={client.inputs} version={`${version} ${tries.done}`} watched={tries.watched} open={trail[0]} onNumber={(step) => views.walk([step])} onUnwatch={(id) => setWatch(id, false)} />
    if (page.at === 'checks')
      return (
        <Checks
          overview={overview}
          looked={saved.looked}
          all={all}
          onAll={showAll}
          onLook={(id, done) => onKeep('looked', id, done ? 'yes' : '')}
          onCell={(ref) => views.openSheet(ref.sheet, [{ area: single(ref) }])}
          onSheet={(sheet) => views.openSheet(sheet)}
        />
      )
    const sheet = sheets.find((s) => s.name === page.sheet)!
    const picked = last?.area ?? page.mark
    const used = answer?.cell?.parts.map((part) => part.area) ?? []
    const odd = left.flatMap((c) => c.refs.filter((r) => r.sheet === sheet.name))
    return (
      <SheetPage
        key={sheet.name}
        overview={overview}
        sheet={sheet}
        all={all}
        onAll={showAll}
        onSheet={(name) => views.openSheet(name)}
        marks={{ picked: picked?.sheet === sheet.name, used: used.some((a) => a.sheet === sheet.name), odd: odd.length > 0 }}
        height={full ? '11.5rem' : undefined}
        note={<Note about="this sheet" saved={Object.hasOwn(saved.notes, sheet.name) ? saved.notes[sheet.name]! : ''} unsaved={isUnsaved(sheet.name)} onSave={(text) => onKeep('notes', sheet.name, text)} />}
      >
        <Cells
          key={n}
          overview={overview}
          sheet={sheet}
          place={page.place}
          picked={picked}
          used={used}
          odd={odd}
          tried={tries.done}
          onMove={(place) => (views.grid.current = place)}
          rows={client.rows}
          next={client.next}
          watched={new Set(watch.map(key))}
          told={tries.told}
          show={only}
          onShow={setOnly}
          onOpen={(row, col) => views.walk([{ area: single({ sheet: sheet.name, row, col }) }])}
        />
      </SheetPage>
    )
  }

  return (
    <div ref={root} className={['app', last && 'open', full && 'full', shut && 'menu-shut', strip && 'details-shut'].filter(Boolean).join(' ')} style={{ '--menu': prefs.menuWidth && `${prefs.menuWidth}px`, '--details': prefs.detailsWidth && `${prefs.detailsWidth}px` } as CSSProperties}>
      <Rail
        sheets={sheets}
        page={page}
        n={n}
        seen={seen}
        left={left.length}
        aim={tour.aim === 'checks'}
        small={small}
        shut={shut}
        onShut={(menu) => setPrefs({ menu })}
        onSummary={() => views.go(views.summary.current!.page)}
        onMap={toMap}
        onTry={() => views.go({ at: 'try' })}
        onChecks={() => views.go({ at: 'checks' })}
        onSheet={(sheet) => views.openSheet(sheet)}
        onOtherFile={onOtherFile}
        example={example}
      />
      <div className="side">
        {!small && !shut && !full && <Handle label="Width of the menu" side="left" width={prefs.menuWidth} range={MENU} onWidth={(width) => setPrefs({ menuWidth: width as number })} />}
        {last && !narrow && !strip && <Handle label="Width of the details" side="right" width={prefs.detailsWidth} range={DETAILS} onWidth={(width) => setPrefs({ detailsWidth: width as number })} />}
        <div className="top" role="region" aria-label="Search and tour">
          <div className="tools">
            <Finder
              sheets={sheets}
              find={client.find}
              big={overview.main === null}
              version={`${version} ${tries.done} ${tries.told}`}
              onSheet={(sheet) => views.openSheet(sheet)}
              onNumber={openNumber}
              onText={(step) => views.openSheet(step.area.sheet, [step])}
            />
            <button className="tool" aria-pressed={prefs.compact} onClick={() => setPrefs({ compact: !prefs.compact })} title="Make everything on the page smaller">
              <Icon name="small" />
              <span>Compact</span>
            </button>
            <button className="tool fill" onClick={() => fill(true)} title="Fill the screen with this page">
              <Icon name="full" />
              <span>Full screen</span>
            </button>
          </div>
          {!saidBeside && (
            <TryingBar
              tries={tries}
              names={names}
              listed={listed && !alone}
              onNumber={(step) => views.walk([step])}
              onClear={() => {
                tries.clear()
                focusPage()
              }}
            />
          )}
          {(tour.running || offered) && (
            <Tour
              steps={plan.steps}
              done={tour.done}
              say={tour.say}
              onStart={tour.start}
              onHelp={() => void tour.help()}
              onStop={() => {
                tour.stop()
                onToured()
                focusPage()
              }}
              onOwn={example ? onOtherFile : undefined}
            />
          )}
        </div>
        {full && (
          <button className="leave" onClick={() => fill(false)}>
            <Icon name="leave" />
            Leave full screen
          </button>
        )}
        {alone ? panel() : middle()}
        <Tabs sheets={sheets} open={sheetName} onSheet={(sheet) => views.openSheet(sheet)} />
      </div>
      {last && !alone && (strip ? folded() : panel())}
    </div>
  )

  /** The details folded to a strip, which still says what is open. */
  function folded() {
    const { cell, block } = answer ?? {}
    return (
      <aside className="strip" aria-label="Details, folded">
        <button aria-label="Open the details" title="Open the details" onClick={() => setPrefs({ details: false })}>
          <Icon name="openRight" />
        </button>
        <p>
          {cell ? (
            <>
              {cell.name}{' '}
              <b>
                <Num {...cell} />
              </b>
            </>
          ) : (
            block && `Cells ${block.address} on ${sheetTitle(last!.area.sheet)}`
          )}
        </p>
      </aside>
    )
  }

  function panel() {
    return (
      <Panel
        trail={trail}
        tries={tries}
        answers={answers}
        failed={failed}
        left={left}
        aim={tour.aim}
        notes={saved.notes}
        isUnsaved={isUnsaved}
        alone={alone}
        onItsSheet={!alone && page.at === 'sheet'}
        onMap={page.at === 'map'}
        show={show}
        onShow={(show) => setMoving(show === 'moves' ? idOf(last!.area) : undefined)}
        moves={moves}
        unseen={overview.unseen}
        watching={overview.untried || !open ? undefined : watch.some((ref) => key(ref) === key(open))}
        onWatch={(on) => setWatch(key(open!), on)}
        onMapPage={toMap}
        onWalk={(trail) => {
          // What is far from the open number is not on the map around it.
          if (page.at === 'map' && show === 'moves' && trail.length > view.trail.length) openNumber(trail.at(-1)!)
          else views.walk(trail)
        }}
        onFold={alone || narrow ? undefined : () => setPrefs({ details: true })}
        forced={tour.running}
        onBack={() => history.back()}
        onClose={() => views.walk([])}
        onSheet={() => (alone ? views.openSheet(last!.area.sheet, [], last!.area) : views.openSheet(last!.area.sheet, trail))}
        onNote={(id, text) => onKeep('notes', id, text)}
        onRename={onRename}
      />
    )
  }
}
