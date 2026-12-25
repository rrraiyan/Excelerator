// How far the tour is, and what it does and points at.
import { useEffect, useRef, useState } from 'react'
import type { Explained } from '../types'
import { tryAnother } from './TryIt'
import type { Tries } from './tries'
import { idOf, refOf, type Step, type Views } from './views'
import { type Client, type Plan, wayFrom } from './way'

type Now = {
  plan: Plan
  client: Client
  views: Views
  tries: Tries
  trail: Step[]
  /** What is known of the open number. */
  cell: Explained | undefined
  /** The page of the checks is open, and they found something. */
  checking: boolean
  found: boolean
  /** The way to the other pages is behind the Menu button. */
  menu: boolean
}

export function useTour({ plan, client, views, tries, trail, cell, checking, found, menu }: Now) {
  const { steps, result, typed } = plan
  const [done, setDone] = useState<number>()
  const step = done === undefined ? undefined : steps[done]
  const last = trail.at(-1)
  const id = last && idOf(last.area)
  /** The open number has the controls for trying. */
  const ready = !!last && !!cell?.tryable && !!tries.effectOf(id!)?.targets.length
  /** What had been tried when the step began. */
  const before = useRef(0)
  /** The number that "Do it for me" is opening, to try another one in its place. */
  const wish = useRef<string>(undefined)

  // A step is done when the person has done it, wherever they did it from.
  useEffect(() => {
    if (done === undefined || !step) return
    const did = {
      result: trail.length > 0,
      follow: cell?.kind === 'typed' && !!cell.number,
      try: tries.done !== before.current && tries.edits.size > 0,
      checks: checking,
    }[step]
    if (!did) return
    before.current = tries.done
    setDone(done + 1)
  })
  useEffect(() => {
    if (!ready || wish.current !== id) return
    wish.current = undefined
    if (step === 'try') tryAnother(cell!, refOf(last!.area), tries)
  })

  /** What the step is about, by the class that marks it. */
  const aim =
    step === 'result' || (step === 'follow' && !last) ? 'result'
    : step === 'follow' && cell?.kind === 'result' ? 'follow'
    : step === 'try' && ready ? 'try'
    : step === 'checks' ? 'checks'
    : undefined
  const n = views.entry?.n
  // Brings it into view, below the tour. The rail stays where it is, as the last step can begin while a slider is held.
  useEffect(() => {
    const target = document.querySelector('.app .aim')
    if (!target || target.closest('.rail')) return
    // Nothing is returned here: a browser may answer a scroll with a promise, which React would take for a clean-up.
    if (target.closest('.app > .panel')) {
      target.scrollIntoView({ block: 'nearest' })
      return
    }
    const top = document.querySelector('.top')!.getBoundingClientRect().height + 12
    const { top: from, bottom: to } = target.getBoundingClientRect()
    if (from < top || to - from > innerHeight - top) scrollBy(0, from - top)
    else if (to > innerHeight - 12) scrollBy(0, to - innerHeight + 12)
  }, [aim, n, step])

  function say() {
    if (step === 'result') return `These are the numbers this file works out. Press ${result!.name}.`
    if (step === 'follow') return `${last ? 'Each line is a number it was made from.' : `Press ${result!.name} again.`} Keep pressing lines until you reach one that someone typed.`
    if (step === 'try') {
      if (!ready) return `Open a number someone typed, such as ${typed!.name}. Then try another one in its place.`
      return `${cell!.tryable!.value ? 'Move the slider' : 'Type a number'} and watch the results change. Your file stays as it is.`
    }
    return `Open Worth checking. ${menu ? 'It is in the menu at the top. ' : ''}${found ? 'It lists what looks unusual in this file.' : 'Nothing was found in this file, and the page says what we look for.'}`
  }

  const about = () => views.summary.current!.page
  async function help() {
    if (step === 'result') views.go(about(), [result!.step])
    else if (step === 'follow') {
      const n = views.now()
      const way = last && (await wayFrom(client, trail).catch(() => undefined))
      // The person went on by themselves meanwhile.
      if (views.now() !== n) return
      if (way) views.walk(way.trail)
      else views.go(about(), typed!.trail)
    } else if (step === 'try') {
      if (ready) return tryAnother(cell!, refOf(last!.area), tries)
      wish.current = idOf(typed!.trail.at(-1)!.area)
      views.go(about(), typed!.trail)
    } else if (step === 'checks') views.go({ at: 'checks' })
  }

  return {
    running: done !== undefined,
    done,
    aim,
    /** The result it points at. */
    result: aim === 'result' ? idOf(result!.step.area) : undefined,
    say: step ? say() : '',
    help,
    start() {
      before.current = tries.done
      views.go(about())
      setDone(0)
    },
    stop() {
      wish.current = undefined
      setDone(undefined)
    },
  }
}
