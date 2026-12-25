import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type CellRef, type Check, type Explained, key, type Overview, sheetTitle, type Target, type Trust } from '../types'
import { Breakdown } from './Breakdown'
import { Flow } from './Flow'
import { Fold } from './Fold'
import { Forget } from './Forget'
import { Icon } from './Icon'
import { Num } from './Num'
import { sizeOf } from './Panel'
import { idOf, single, type Step, type View } from './views'
import { count, counted, countOrNo, stated, UNSEEN } from './words'

/** A matched result needs no words, and one without a stored result has them in place of its value. */
const UNSAID: Trust[] = ['matched', 'nostored']
/** Results looked at for one whose parts can be drawn. */
const DRAWN = 3
/** Checks named on this page, when there are more than one could take in. */
const NAMED = 4

type Props = {
  name: string
  overview: Overview
  view: View
  /** The watched numbers that are no main result. */
  watched: Target[]
  /** The checks that were not looked at yet. */
  left: Check[]
  /** Tries a number beside the results. */
  quick: ReactNode
  read: (ref: CellRef) => Promise<Explained>
  /** Changes with the names and the tried numbers. */
  state: string
  onNumber: (step: Step) => void
  onSheet: (sheet: string) => void
  onAll: (kind: string) => void
  onChecks: () => void
  onMap: () => void
  onTry: () => void
  onForget: () => boolean
  /** The result the tour points at. */
  aim: string | undefined
  /** Starts the tour, where it is not on the page already. */
  onTour: (() => void) | undefined
}

export function Summary({ name, overview, view, watched, left, quick, read, state, onNumber, onSheet, onAll, onChecks, onMap, onTry, onForget, aim, onTour }: Props) {
  const { sheets, links, typed, formulas, main } = overview
  return (
    <main aria-label="About this file">
      <div className="stack">
        <h1 tabIndex={-1}>{name}</h1>
        <p className="lead">
          {count(sheets.length, 'sheet')} with {countOrNo(typed, 'typed number')} and {countOrNo(formulas, 'formula')}.
        </p>
        {onTour && (
          <button className="quiet" onClick={onTour}>
            Show me around
          </button>
        )}
      </div>
      <div className={main && formulas > 0 ? 'split' : undefined}>
        {main && formulas > 0 && (
          <div className="part">
            <Results overview={overview} main={main} watched={watched} open={view.trail[0]} aim={aim} onNumber={onNumber} onSheet={onSheet} />
            {/* The number that is open says this itself. */}
            {!view.trail.length && <Drawn main={main} read={read} state={state} onNumber={onNumber} />}
          </div>
        )}
        <div className="part">
          {quick}
          <section className="stack" aria-label="Can you trust it?">
            <Fold id="trust" title="Can you trust it?">
              <State overview={overview} />
              {overview.macros && <p>This file has macros, which are small programs. They were not run, so what they would do is not shown here.</p>}
              <Left things={overview.things} left={left} onChecks={onChecks} />
            </Fold>
          </section>
        </div>
      </div>
      {formulas > 0 && (
        <section className="stack" aria-label="What do you want to do?">
          <Fold id="ways" title="What do you want to do?">
          <ul className="ways">
            <Way icon="map" title="See what is connected" text={main ? 'Pick a number and see what it is made of and what it moves.' : 'Pick a number and see what it is made of.'} onGo={onMap} />
            {!overview.untried && <Way icon="tune" title="Try a number" text="Change a price or a rate and watch your results move." onGo={onTry} />}
          </ul>
          </Fold>
        </section>
      )}
      {/* Sheets without links have no map. */}
      {!links.length && <Flow overview={overview} pick={undefined} all={view.all} onPick={onSheet} onAll={onAll} onOpen={onSheet} />}
      <Forget onDelete={onForget} />
    </main>
  )
}

const Way = ({ icon, title, text, onGo }: { icon: 'map' | 'tune'; title: string; text: string; onGo: () => void }) => (
  <li>
    <button onClick={onGo}>
      <Icon name={icon} />
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
      <Icon name="next" />
    </button>
  </li>
)

type ResultsProps = { overview: Overview; main: NonNullable<Overview['main']>; watched: Target[]; open: Step | undefined; aim: string | undefined; onNumber: (step: Step) => void; onSheet: (sheet: string) => void }

function Results({ overview: { sheets, tour, noneStored, links, unseen }, main, watched, open, aim, onNumber, onSheet }: ResultsProps) {
  if (!main.length)
    return (
      <section className="stack" aria-label="Results">
        <h2>Results</h2>
        <p>{noneStored ? 'The file holds no results, so there are none to show here.' : 'No single result stands out in this file.'}</p>
        <p>Open a sheet to see its numbers{links.length > 0 ? ':' : '.'}</p>
        {/* Without links, the sheets are listed right below. */}
        {links.length > 0 && (
          <div className="row">
            {tour
              .filter((name) => !sheets.find((s) => s.name === name)!.hidden)
              .slice(0, 3)
              .map((name) => (
                <button key={name} onClick={() => onSheet(name)}>
                  {sheetTitle(name)}
                </button>
              ))}
          </div>
        )}
        <Watched list={watched} open={open} onNumber={onNumber} />
      </section>
    )
  return (
    <section className="stack" aria-label="Results">
      <Fold id="results" title="Results" forced={!!aim}>
      <ul className="list results">
        {main.map(({ ref, name, value, now, unsure, rough, trust }) => {
          const area = single(ref)
          const id = idOf(area)
          return (
            <li key={id}>
              <button className={id === aim ? 'aim' : undefined} aria-pressed={!!open && idOf(open.area) === id} onClick={() => onNumber({ area })}>
                <span className="pair">
                  <span>
                    {name}
                    {!UNSAID.includes(trust) && !unsure && <small>{stated(trust)}</small>}
                    {rough && <small>Shown without its Excel format</small>}
                  </span>
                  {value === null ? <span className="muted">No result stored</span> : (
                    <b className={unsure ? 'longer' : sizeOf(now ?? value)}>
                      <Num {...{ value, now, unsure, trust }} />
                    </b>
                  )}
                </span>
                <Icon name="next" />
              </button>
            </li>
          )
        })}
      </ul>
      <p className="small muted">
        These look like the final answers in your file: {unseen && 'as far as we can see, '}almost nothing else is worked out from them.
        {main.some((r) => r.found) && ' Their names are the text next to them, so check them.'} Press one to see what it is made of.
      </p>
      {unseen && <p className="small muted">{UNSEEN}</p>}
      </Fold>
      <Watched list={watched} open={open} onNumber={onNumber} />
    </section>
  )
}

/** What the first result is made of, with the size of each part. */
function Drawn({ main, read, state, onNumber }: { main: NonNullable<Overview['main']>; read: (ref: CellRef) => Promise<Explained>; state: string; onNumber: (step: Step) => void }) {
  const [cell, setCell] = useState<Explained>()
  const refs = main.slice(0, DRAWN).map((r) => r.ref)
  /** The one that was drawn stays, also when a number that is tried leaves it without parts. */
  const drawn = useRef<string>(undefined)
  useEffect(() => {
    let live = true
    async function look() {
      const kept = refs.filter((ref) => key(ref) === drawn.current)
      for (const ref of kept.length ? kept : refs) {
        const cell = await read(ref)
        if (!live) return
        if (cell.steps?.lines.some((line) => 'share' in line)) {
          drawn.current = key(ref)
          return setCell(cell)
        }
      }
      setCell(undefined)
    }
    // The page says it when the worker is gone.
    look().catch(() => {})
    return () => {
      live = false
    }
  }, [refs.map(key).join(), state])
  return cell?.steps ? <Breakdown steps={cell.steps} total={cell} called={cell.name} level="h2" onOpen={onNumber} /> : null
}

/** The numbers a person added to the ones that are watched. */
function Watched({ list, open, onNumber }: { list: Target[]; open: Step | undefined; onNumber: (step: Step) => void }) {
  if (!list.length) return null
  return (
    <Fold id="watching" title="You are also watching" level="h3">
      <ul className="list results">
        {list.map((t) => {
          const id = idOf(t.area)
          return (
            <li key={id}>
              <button aria-pressed={!!open && idOf(open.area) === id} onClick={() => onNumber({ area: t.area })}>
                <span className="pair">
                  <span>
                    {t.label}
                    {t.rough && <small>Shown without its Excel format</small>}
                  </span>
                  <b className="plain">
                    <Num {...t} />
                  </b>
                </span>
                <Icon name="next" />
              </button>
            </li>
          )
        })}
      </ul>
    </Fold>
  )
}

/** How far the results can be trusted. */
function State({ overview: { formulas, results, noneStored, reason, main } }: { overview: Overview }) {
  if (!formulas) return <p>This file has no formulas, so there is nothing to work out again.</p>
  if (main === null) return <Doubt text="This file is too large to work out here. You see the results stored in it, and we did not check them." />
  if (noneStored) return <Doubt text="This file holds formulas but no results. Open it in Excel, save it once, then open it here again." />
  const states = (['matched', 'mismatch', 'random', 'nostored', 'unchecked'] as const).filter((state) => results[state])
  return (
    <>
      {results.matched === formulas ? (
        <p className="ok">
          <Icon name="check" />
          <span>{formulas === 1 ? 'We worked out the one formula again and got the same answer as Excel.' : `We worked out all ${formulas.toLocaleString('en')} formulas again and got the same answers as Excel.`}</span>
        </p>
      ) : (
        <ul className="stack">
          {states.map((state) => (
            <li key={state} className={state === 'matched' ? 'ok' : 'doubt'}>
              <Icon name={state === 'matched' ? 'check' : 'alert'} />
              <span>{counted(state, results[state]!, formulas)}</span>
            </li>
          ))}
        </ul>
      )}
      {reason && <p>{reason}</p>}
    </>
  )
}

const Doubt = ({ text }: { text: string }) => (
  <p className="doubt">
    <Icon name="alert" />
    <span>{text}</span>
  </p>
)

/** What is still worth checking, by name. */
function Left({ things, left, onChecks }: { things: Check[]; left: Check[]; onChecks: () => void }) {
  if (!things.length)
    return (
      <>
        <p>Nothing found by the checks we run.</p>
        <button className="quiet" onClick={onChecks}>
          See what we look for
        </button>
      </>
    )
  if (!left.length)
    return (
      <p className="ok">
        <Icon name="check" />
        <span>You have looked at everything on the list.</span>
      </p>
    )
  return (
    <>
      <p>{count(left.length, 'thing')} still worth checking:</p>
      <ul className="todo">
        {left.slice(0, left.length > NAMED + 1 ? NAMED : undefined).map(({ id, title }) => (
          <li key={id}>
            <button onClick={onChecks}>
              <Icon name="alert" />
              <span>{title}</span>
            </button>
          </li>
        ))}
      </ul>
      {left.length > NAMED + 1 && (
        <button className="quiet" onClick={onChecks}>
          See all {left.length}
        </button>
      )}
    </>
  )
}
