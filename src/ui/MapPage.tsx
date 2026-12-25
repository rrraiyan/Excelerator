import { type MainResult, type Overview } from '../types'
import { Flow } from './Flow'
import { type MapClient, NumberMap } from './NumberMap'
import { Num } from './Num'
import { idOf, single, type Step } from './views'

type Props = {
  overview: Overview
  client: MapClient
  of: 'numbers' | 'sheets'
  pick: string | undefined
  all: string[]
  /** The number in the middle, and the path from it to the open one. */
  root: Step | undefined
  trail: Step[]
  state: string
  watched: ReadonlySet<string>
  onWalk: (trail: Step[]) => void
  onRoot: (step: Step) => void
  onOf: (of: 'numbers' | 'sheets') => void
  onPick: (sheet: string) => void
  onAll: (kind: string) => void
  onSheet: (sheet: string) => void
}

/** The map of a number, or of the sheets from typed numbers to results. */
export function MapPage({ overview, client, of, pick, all, root, trail, state, watched, onWalk, onRoot, onOf, onPick, onAll, onSheet }: Props) {
  /** Sheets that have no links are no map. */
  const linked = overview.links.length > 0
  const sheets = linked && of === 'sheets'
  return (
    <main aria-label="Map" className="wide map">
      <div className="title">
        <h1 tabIndex={-1}>Map</h1>
        {linked && (
          <div className="tabs" role="group" aria-label="Map of">
            <button aria-pressed={of === 'numbers'} onClick={() => onOf('numbers')}>
              Numbers
            </button>
            <button aria-pressed={of === 'sheets'} onClick={() => onOf('sheets')}>
              Sheets
            </button>
          </div>
        )}
        {!sheets && root && <p className="muted small">Press a box to read about it, and + to open what is behind it. Drag to move, and turn the wheel to zoom.</p>}
      </div>
      {sheets ? (
        <Flow overview={overview} pick={pick} all={all} onPick={onPick} onAll={onAll} onOpen={onSheet} />
      ) : root ? (
        <NumberMap key={idOf(root.area)} {...{ overview, client, root, trail, state, watched, onWalk, onRoot }} />
      ) : (
        <Start main={overview.main ?? []} formulas={overview.formulas} onOpen={onRoot} />
      )}
    </main>
  )
}

function Start({ main, formulas, onOpen }: { main: MainResult[]; formulas: number; onOpen: (step: Step) => void }) {
  return (
    <section className="stack" aria-label="Pick a number">
      <p>{formulas ? 'Pick a number to see what it is made of and what it moves.' : 'This file has no formulas, so no number in it is made of others.'}</p>
      {main.length > 0 && (
        <ul className="apart">
          {main.map(({ ref, name, value, now, unsure, trust }) => (
            <li key={idOf(single(ref))}>
              <button className="box result" onClick={() => onOpen({ area: single(ref) })}>
                <span>{name}</span>
                {value !== null && (
                  <b>
                    <Num {...{ value, trust, ...(now !== undefined && { now }), ...(unsure && { unsure }) }} />
                  </b>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">{main.length ? 'For any other number, search above' : 'Search above'}, or open a sheet and press the number there.</p>
    </section>
  )
}
