import { type ReactNode, useState } from 'react'
import { setCard, usePrefs } from '../prefs'

type Props = {
  /** The page remembers a card with an id, on every file. Without one it is open or folded for as long as it shows. */
  id?: string
  title: ReactNode
  level?: 'h2' | 'h3'
  /** It begins folded. */
  shut?: boolean
  /** Open whatever was chosen, as the tour points into it. */
  forced?: boolean
  children: ReactNode
}

/** A card that can be folded to its heading. */
export function Fold({ id, title, level: Heading = 'h2', shut, forced, children }: Props) {
  const { cards } = usePrefs()
  const [own, setOwn] = useState(!shut)
  const open = forced || (id === undefined ? own : (cards[id] ?? !shut))
  return (
    <details
      className="card"
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open
        if (now === open) return
        if (id === undefined) setOwn(now)
        else setCard(id, now)
      }}
    >
      <summary>
        <Heading>{title}</Heading>
      </summary>
      <div className="stack">{children}</div>
    </details>
  )
}
