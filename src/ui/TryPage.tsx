import { useEffect, useRef, useState } from 'react'
import { type Input, type Overview, sheetTitle, type Target } from '../types'
import { Fold } from './Fold'
import { Icon } from './Icon'
import { Num } from './Num'
import { WHY } from './TryIt'
import { idOf, type Step } from './views'
import { count } from './words'

type Props = {
  overview: Overview
  inputs: () => Promise<Input[]>
  /** Rises when a name changes, and when another number is tried. */
  version: string
  watched: Target[]
  open: Step | undefined
  onNumber: (step: Step) => void
  onUnwatch: (id: string) => void
}

/** Where to begin with trying: the typed numbers that move results, and the numbers to keep an eye on. */
export function TryPage({ overview: { untried, sheets }, inputs, version, watched, open, onNumber, onUnwatch }: Props) {
  const [found, setFound] = useState<Input[]>()
  const watching = useRef<HTMLElement>(null)
  useEffect(() => {
    if (untried) return
    let live = true
    inputs().then(
      (list) => live && setFound(list),
      () => live && setFound([]),
    )
    return () => {
      live = false
    }
  }, [sheets, version])
  const why = untried === 'unused' ? 'This file has no formulas, so changing a number would move nothing else.' : untried && WHY[untried]
  return (
    <main aria-label="Try a number">
      <div className="stack">
        <h1 tabIndex={-1}>Try a number</h1>
        <p className="lead">{why ?? 'What if a price went up, or a rate went down? Pick a number, change it, and watch your results move. Your file stays as it is.'}</p>
      </div>
      {!untried && (
        <div className="split">
          <section aria-label="Numbers to try">
            <Fold id="inputs" title="Numbers to try">
              {!found ? (
                <p role="status" className="muted">Looking for the numbers that matter most</p>
              ) : found.length ? (
                <>
                  <p className="muted">{found[0]!.toResult ? 'Someone typed these in, and your results depend on them.' : 'Someone typed these in, and other numbers are worked out from them.'}</p>
                  <ul className="list results">
                    {found.map((input) => (
                      <li key={idOf(input.area)}>
                        <button aria-pressed={!!open && idOf(open.area) === idOf(input.area)} onClick={() => onNumber({ area: input.area })}>
                          <span className="pair">
                            <span>
                              {input.label}
                              <small>
                                {sheetTitle(input.sheet)}. Can move {count(input.moves, 'number')}
                              </small>
                            </span>
                            <b className="plain">
                              <Num {...input} />
                            </b>
                          </span>
                          <Icon name="next" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="small muted">Any other typed number works too. Search for it above, or press it on its sheet.</p>
                </>
              ) : (
                <p>We found no typed number that moves another one. Here the formulas may work with words or dates.</p>
              )}
            </Fold>
          </section>
          <section ref={watching} aria-label="Numbers you are watching">
            <Fold id="watched" title="Numbers you are watching">
              <p className="muted">These stay in view while you try things. To add one, open it and press Watch.</p>
              {watched.length > 0 ? (
                <ul className="watching">
                  {watched.map((t) => (
                    <li key={idOf(t.area)}>
                      <button className="pair" onClick={() => onNumber({ area: t.area })}>
                        <span>{t.label}</span>
                        <b>
                          <Num {...t} />
                        </b>
                      </button>
                      <button className="close" aria-label={`Stop watching ${t.label}`}
                        onClick={() => {
                          // This button goes away, and the keyboard needs a place to go on from.
                          watching.current?.querySelector('summary')?.focus()
                          onUnwatch(idOf(t.area))
                        }}
                      >
                        <Icon name="close" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>You are not watching any number now.</p>
              )}
            </Fold>
          </section>
        </div>
      )}
    </main>
  )
}
