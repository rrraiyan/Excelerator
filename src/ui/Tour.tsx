import { useEffect, useRef } from 'react'
import { Icon } from './Icon'
import type { TourStep } from './way'
import { listed } from './words'

const TITLES: Record<TourStep, string> = { result: 'Start with a result', follow: 'Follow it back', try: 'Try a different number', checks: 'See what to question' }
const CAN: Record<TourStep, string> = { result: 'open any number', follow: 'follow it back', try: 'try a change', checks: 'see what to question' }
const COUNT = ['', '', 'Two', 'Three', 'Four']

type Props = {
  steps: TourStep[]
  /** How many are done. Undefined while the tour is only offered. */
  done: number | undefined
  /** What to do now. */
  say: string
  onStart: () => void
  onHelp: () => void
  onStop: () => void
  /** The file is the example. Opens another one in its place. */
  onOwn: (() => void) | undefined
}

/** Offers the tour, or says what its next step is. Everything on the page can be used meanwhile. */
export function Tour({ steps, done, say, onStart, onHelp, onStop, onOwn }: Props) {
  const main = useRef<HTMLButtonElement>(null)
  const offered = done === undefined
  const step = offered ? undefined : steps[done]
  // What started it may be gone.
  useEffect(() => {
    if (!offered) main.current!.focus({ preventScroll: true })
  }, [offered])

  return (
    <section className="coach" aria-label="Tour">
      {!offered && (
        <ol className="dots" aria-label={`${done} of ${steps.length} steps done`}>
          {steps.map((name, i) => (
            <li key={name} className={i < done ? 'done' : undefined} aria-current={i === done ? 'step' : undefined}>
              {i < done ? <Icon name="check" /> : <span aria-hidden="true">{i + 1}</span>}
              <span className="vh">
                {TITLES[name]}
                {i < done && ', done'}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="words" role="status">
        <h2>{offered ? (onOwn ? 'This café is made up, so play with anything' : 'New to this file?') : step ? TITLES[step] : 'You know your way around'}</h2>
        <p>{offered ? `${COUNT[steps.length]} small steps show you how to find your way around it.` : step ? say : `You can ${listed(steps.map((name) => CAN[name]))}.`}</p>
      </div>
      <div className="row">
        {/* One button all the way, so that it keeps the focus. */}
        <button ref={main} className={offered || !step ? 'main' : undefined} onClick={offered ? onStart : step ? onHelp : onStop}>
          {offered ? 'Show me around' : step ? 'Do it for me' : 'Finish'}
        </button>
        {onOwn && (offered || !step) && <button onClick={onOwn}>Open your own file</button>}
        {(offered || step) && (
          <button className="quiet" onClick={onStop}>
            {offered ? 'No thanks' : 'Stop'}
          </button>
        )}
      </div>
    </section>
  )
}
