import { type ReactNode, useState } from 'react'
import { columnLetters } from '../package/refs'
import { type CellRef, type Check, type Overview, sheetTitle } from '../types'
import { Fold } from './Fold'
import { Icon } from './Icon'
import { place } from './words'

/** More checks than this are shown when asked. */
const SHOWN = 30
/** And more cells or sheets of one check than this. */
const PLACES = 8

type Props = {
  overview: Overview
  looked: Record<string, string>
  /** The lists shown whole: 'checks', or the id of a check for its cells or sheets. */
  all: string[]
  onAll: (list: string) => void
  /** False when the device did not keep it. */
  onLook: (id: string, done: boolean) => boolean
  onCell: (ref: CellRef) => void
  onSheet: (sheet: string) => void
}

/** What looks unusual in the file, to be ticked off. */
export function Checks({ overview: { things, main, results, unseen }, looked, all, onAll, onLook, onCell, onSheet }: Props) {
  const [kept, setKept] = useState(true)
  const isDone = ({ id }: Check) => Object.hasOwn(looked, id)
  const big = main === null
  const whole = all.includes('checks')
  // This check is only named when a result was compared.
  const compared = !!(results.matched || results.mismatch)
  const ran = `errors, links to other files${big ? ' and hidden sheets' : `, hidden sheets, ${unseen ? '' : 'sheets that are not linked to the others, '}${compared ? 'typed numbers in a row of formulas, and results we could not confirm' : 'and typed numbers in a row of formulas'}`}`
  return (
    <main>
      <div className="stack">
        <h1 tabIndex={-1}>Worth checking</h1>
        <p className="lead">{!things.length ? 'Nothing found by the checks we run.' : things.every(isDone) ? 'All done. You have looked at everything on this list.' : 'These look unusual. Some may be fine, so tick them off once you know.'}</p>
        <p role="status">{!kept && 'Could not be saved on this device.'}</p>
      </div>
      {things.length > 0 && (
        <ol className="checks">
          {things.slice(0, whole ? undefined : SHOWN).map((check) => {
            const { id, title, why, act, refs, sheets = [], some } = check
            const done = isDone(check)
            return (
              <li key={id} className={done ? 'done' : undefined}>
                <Fold
                  title={
                    <>
                      <Icon name={done ? 'check' : 'alert'} />
                      <span>{title}</span>
                    </>
                  }
                >
                <p>{why}</p>
                <p className="muted">{act}</p>
                <Places some={some} whole={all.includes(id)} onAll={() => onAll(id)} places={refs.length ? cellPlaces(refs, onCell) : sheets.map((name) => ({ label: sheetTitle(name), onOpen: () => onSheet(name) }))} />
                <div className="row">
                  {(refs[0] || sheets.length > 0) && (
                    <button className="main" onClick={() => (refs[0] ? onCell(refs[0]) : onSheet(sheets[0]!))}>
                      Show me
                    </button>
                  )}
                  <button onClick={() => setKept(onLook(id, !done))}>
                    {done ? 'Look at it again' : 'I have looked at this'}
                  </button>
                </div>
                </Fold>
              </li>
            )
          })}
        </ol>
      )}
      {!whole && things.length > SHOWN && (
        <button className="after" onClick={() => onAll('checks')}>
          Show all {things.length}
        </button>
      )}
      <div className="stack small muted">
        <p>We look for {ran}.</p>
        {big && <p>In a file this large, typed numbers in a row of formulas are looked for only in the first rows of each sheet.</p>}
      </div>
    </main>
  )
}

type Place = { label: ReactNode; onOpen: () => void }

function cellPlaces(refs: Check['refs'], onCell: (ref: CellRef) => void): Place[] {
  const oneSheet = refs.every((r) => r.sheet === refs[0]!.sheet)
  return refs.map((ref) => {
    const address = columnLetters(ref.col) + ref.row
    return { label: ref.name === address && oneSheet ? address : <span>{ref.name} <small className="muted">{oneSheet ? address : place(ref)}</small></span>, onOpen: () => onCell(ref) }
  })
}

/** The cells or sheets of one check. For a single one there is "Show me". */
function Places({ places, some, whole, onAll }: { places: Place[]; some: Check['some']; whole: boolean; onAll: () => void }) {
  const short = !whole && places.length > PLACES + 1
  return (
    <>
      {places.length > 1 && (
        <ul className="places">
          {places.slice(0, short ? PLACES : undefined).map(({ label, onOpen }, i) => (
            <li key={i}>
              <button className="chip" onClick={onOpen}>
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* The button says it where there is one. */}
      {some === 'rows' && !short && <p className="small muted">These are the ones in the first rows.</p>}
      {short && (
        <button className="quiet" onClick={onAll}>
          {some === 'first' ? `Show the first ${places.length}` : some === 'rows' ? `Show the ${places.length} in the first rows` : `Show all ${places.length}`}
        </button>
      )}
    </>
  )
}
