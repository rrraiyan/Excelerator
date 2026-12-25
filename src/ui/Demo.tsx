import { useRef, useState } from 'react'
import { Breakdown } from './Breakdown'
import { demoAnswers, demoStart } from './example'
import { Icon } from './Icon'
import { NumberCard } from './Panel'
import { idOf, type Step } from './views'

/** One number of the café example, to be followed back before any file is opened. */
export function Demo() {
  const [trail, setTrail] = useState([demoStart])
  const root = useRef<HTMLElement>(null)
  const cell = demoAnswers.get(idOf(trail.at(-1)!.area))!.cell!

  function walk(next: Step[]) {
    setTrail(next)
    // The card is there once this press has been dealt with.
    requestAnimationFrame(() => {
      const heading = root.current?.querySelector<HTMLElement>('.now h3')
      heading?.focus({ preventScroll: true })
      heading?.parentElement!.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <section ref={root} className="demo" aria-label="Try it now">
      <div className="stack">
        <h2>Try it now</h2>
        <p className="muted">{cell.steps ? 'This is one number from a café plan. Press a line to see where it comes from.' : 'You reached a number someone typed. That is where every result starts.'}</p>
      </div>
      <NumberCard trail={trail} answers={demoAnswers} level="h3" onWalk={walk} />
      {cell.steps ? (
        <Breakdown steps={cell.steps} total={cell} level="h3" onOpen={(step) => walk([...trail, step])} />
      ) : (
        <button onClick={() => walk([demoStart])}>
          <Icon name="back" />
          Start again
        </button>
      )}
    </section>
  )
}
