// The numbers that are tried in place of the file's own. Nothing of it is stored.
import { useEffect, useRef, useState } from 'react'
import { CANNOT, type CellRef, type Edit, key, type MainResult, type Target, type Tried } from '../types'

/** `name` is the one it had when it was tried, and `digits` are those behind the point that it is written with. */
export type Trying = Edit & { name: string; digits: number; percent: boolean }
type All = Map<string, Trying>
/** What a number changes, as the last try told it. */
export type Effect = Pick<Exclude<Tried, { cannot: string }>, 'targets' | 'nearest' | 'moved' | 'unsure'>

const NONE: All = new Map()
const sameNumbers = (a: All, b: All) => a.size === b.size && [...a].every(([id, t]) => b.get(id)?.value === t.value)

/** True once something has taken longer than a moment. */
export function useSlow(busy: boolean) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), 300)
    return () => clearTimeout(timer)
  }, [busy])
  return slow
}

/**
 * `of` is the open number that can be tried, whose results are asked for. `watch` are the numbers kept in view. `version` rises when names change. `onMain`
 * gets the main results after each try; undefined when the worker is gone, and nothing it said of a try holds.
 */
export function useTries(ask: (edits: Edit[], of?: CellRef, watch?: CellRef[]) => Promise<Tried>, of: CellRef | undefined, watch: CellRef[], version: number, onMain: (main: MainResult[] | null | undefined) => void) {
  /** The numbers on the controls, which the results may still have to follow. */
  const [edits, setEdits] = useState(NONE)
  /** Rises whenever what the cells show has changed. */
  const [done, setDone] = useState(0)
  const [effect, setEffect] = useState<Effect & { of: string }>()
  const [watched, setWatched] = useState<Target[]>([])
  /** The numbers to watch that the worker knows of. */
  const [told, setTold] = useState('')
  /** Why the last try was refused. */
  const [cannot, setCannot] = useState<string>()
  const [busy, setBusy] = useState(false)
  const wanted = useRef({ edits: NONE, of, watch })
  const shown = useRef(NONE)
  /** The worker gets one question at a time. The newest one waits, and those between are never asked. */
  const waits = useRef(false)
  const runs = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  function settle(next: All, main: MainResult[] | null | undefined) {
    if (sameNumbers(shown.current, next)) return
    shown.current = next
    onMain(main)
    setDone((n) => n + 1)
  }

  async function run() {
    if (runs.current) return
    runs.current = true
    setBusy(true)
    while (waits.current) {
      waits.current = false
      const { edits, of, watch } = wanted.current
      let answer: Tried | undefined
      try {
        answer = await ask([...edits.values()].map(({ ref, value }) => ({ ref, value })), of, watch)
      } catch (error) {
        // Another file has taken this one's place.
        if ((error as Error).name === 'AbortError') return
      }
      if (!live.current) return
      if (answer && 'targets' in answer) {
        settle(edits, answer.main)
        setTold(watch.map(key).join())
        // The last watched number may have been taken off while this ran.
        setWatched(wanted.current.watch.length ? answer.watched : [])
        if (of) setEffect({ of: key(of), ...answer })
        continue
      }
      const kept = !!answer?.kept
      // Nothing is tried any more. What the results are then is asked again, unless a newer try waits.
      if (!kept) {
        settle(NONE, undefined)
        if (!waits.current) waits.current = !!answer && edits.size > 0
      }
      if (wanted.current.edits !== edits) continue
      setCannot(answer?.cannot ?? CANNOT)
      wanted.current = { ...wanted.current, edits: shown.current }
      setEdits(shown.current)
    }
    runs.current = false
    setBusy(false)
  }

  function put(next: All) {
    setCannot(undefined)
    setEdits(next)
    wanted.current = { edits: next, of, watch }
    waits.current = true
    void run()
  }

  const id = of && key(of)
  const watching = watch.map(key).join()
  useEffect(() => {
    setCannot(undefined)
    wanted.current = { ...wanted.current, of, watch }
    if (!watch.length) setWatched([])
    waits.current = true
    void run()
  }, [id, watching, version])

  return {
    edits,
    /** The numbers that what the cells show still comes from. */
    shown: shown.current,
    /** Nothing is tried any more, and the results still have to follow. */
    clearing: !edits.size && shown.current.size > 0,
    done,
    /** What a number changes, undefined until it is known. */
    effectOf: (id: string): Effect | undefined => (effect?.of === id ? effect : undefined),
    /** The numbers kept in view, with what they show now. */
    watched,
    told,
    cannot,
    slow: useSlow(busy),
    /** Tries a number, or puts it back when it is the file's own. */
    set(trying: Trying, own: number) {
      const next = new Map(edits)
      if (trying.value === own) next.delete(key(trying.ref))
      else next.set(key(trying.ref), trying)
      put(next)
    },
    clear: () => put(NONE),
  }
}
export type Tries = ReturnType<typeof useTries>
