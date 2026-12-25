// What the worker says about the numbers of the path.
import { useEffect, useRef, useState } from 'react'
import type { Area } from '../package/refs'
import { CHANGED, type CellRef, type Explained, key, type Listed, type Moves, type Overview } from '../types'
import { idOf, isSingle, refOf, type Step } from './views'

/** Why something could not be read. */
export const whyNot = (error: unknown, otherwise: string) => ((error as Error).message === CHANGED ? CHANGED : otherwise)

/** One of the two: a cell, or the cells of a block. */
export type Answer = { cell?: Explained; block?: Listed }
export type Ask = { cell: (ref: CellRef) => Promise<Explained>; area: (sheet: string, area: Area) => Promise<Listed> }

/**
 * The answers for a path, by `idOf`. An earlier answer shows until the new one is there. `version` rises when names
 * change, `tried` when other numbers are tried, and `n` with each view. `failed` says why the last number could not be read.
 */
export function useAnswers(client: Ask, sheets: Overview['sheets'], trail: Step[], n: number, version: number, tried: number) {
  const state = `${version} ${tried}`
  // Kept for as long as the file is open: its list of sheets is new for each file.
  const known = useRef<{ sheets: Overview['sheets']; state: string; answers: Map<string, Answer> }>(undefined)
  if (known.current?.sheets !== sheets) known.current = { sheets, state, answers: new Map() }
  const { answers } = known.current
  // What other cells showed during an earlier try, or were called before, is not shown again.
  if (known.current.state !== state) {
    known.current.state = state
    const open = new Set(trail.map((step) => idOf(step.area)))
    for (const id of answers.keys()) if (!open.has(id)) answers.delete(id)
  }
  const [failed, setFailed] = useState<string>()
  const [, setArrived] = useState(0)

  useEffect(() => {
    let live = true
    setFailed(undefined)
    async function ask() {
      // One after the other, as a big book drops a read when the next one comes. The open number goes first.
      for (const [i, { area }] of [...trail].reverse().entries()) {
        let answer: Answer
        try {
          answer = isSingle(area) ? { cell: await client.cell(refOf(area)) } : { block: await client.area(area.sheet, area) }
        } catch (error) {
          if (live && !i && (error as Error).name !== 'AbortError') setFailed(whyNot(error, 'This could not be read. Open the file again.'))
          return
        }
        if (!live) return
        answers.set(idOf(area), answer)
        setArrived((n) => n + 1)
      }
    }
    void ask()
    return () => {
      live = false
    }
  }, [sheets, n, version, tried])

  return { answers, failed }
}

/** What the open number moves, asked only where it is shown. The last answer shows until a newer one is there. `state` rises when names or tried numbers change. */
export function useMoves(moves: (ref: CellRef) => Promise<Moves | null>, ref: CellRef | undefined, state: string) {
  const [found, setFound] = useState<{ id: string; moves: Moves | null }>()
  const id = ref && key(ref)
  useEffect(() => {
    if (!ref) return
    let live = true
    moves(ref).then(
      (moves) => live && setFound({ id: id!, moves }),
      // The page says it when the worker is gone.
      () => {},
    )
    return () => {
      live = false
    }
  }, [id, state])
  return found && found.id === id ? found.moves : undefined
}

/** The names these numbers have now, by cell. One that has had the same name since the file was opened is not there. `version` rises when names change. */
export function useNames(cell: Ask['cell'], refs: CellRef[], version: number) {
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const ids = refs.map(key)
  useEffect(() => {
    if (!version) return
    let live = true
    setNames((names) => new Map([...names].filter(([id]) => ids.includes(id))))
    for (const [i, ref] of refs.entries())
      cell(ref).then(
        ({ name }) => live && setNames((names) => new Map(names).set(ids[i]!, name)),
        // The page says it when the worker is gone.
        () => {},
      )
    return () => {
      live = false
    }
  }, [ids.join(), version])
  return names
}
