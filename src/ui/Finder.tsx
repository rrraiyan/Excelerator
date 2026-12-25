import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { type Found, type Only, type Overview, sheetTitle } from '../types'
import { Icon } from './Icon'
import { Num } from './Num'
import { OnSheet, ShowOnly } from './Show'
import { useSlow } from './tries'
import { refOf, type Step } from './views'
import { place } from './words'

/** How long typing has to stop before it is searched for. */
const PAUSE = 150

type Props = {
  find: (text: string, only?: Only) => Promise<Found>
  sheets: Overview['sheets']
  /** The file is too large to search whole. */
  big: boolean
  /** Changes when what a cell shows or is called may have changed. */
  version: string
  onSheet: (sheet: string) => void
  onNumber: (step: Step) => void
  /** A text is opened where it stands. */
  onText: (step: Step) => void
}

/** Finds sheets, words and numbers. */
export function Finder({ find, sheets, big, version, onSheet, onNumber, onText }: Props) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  /** `text` is what was searched for, and `version` what the cells showed then. */
  const [answer, setAnswer] = useState<{ text: string; version: string; found?: Found }>()
  const root = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLInputElement>(null)
  /** Enter was pressed before the answer was there. */
  const [eager, setEager] = useState(false)

  const [filters, setFilters] = useState(false)
  const [only, setOnly] = useState<Only>({})
  const filtered = !!only.show || only.sheet !== undefined

  const words = text.trim()
  /** What is asked for: some words, some kind of cell, or both. */
  const wanted = words || only.show ? JSON.stringify([words, only]) : ''
  const asked = answer?.text === wanted
  const current = asked && answer.version === version ? answer : undefined
  const searching = open && !!wanted && !current
  const slow = useSlow(searching)

  useEffect(() => {
    if (!open || !wanted) return
    let live = true
    const timer = setTimeout(
      () =>
        find(words, filtered ? only : undefined).then(
          (found) => live && setAnswer({ text: wanted, version, found }),
          (error: Error) => live && error.name !== 'AbortError' && setAnswer({ text: wanted, version }),
        ),
      eager || asked ? 0 : PAUSE,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [open, wanted, version, eager])

  const hits = [
    ...(current?.found?.sheets ?? []).map((sheet) => ({ key: `sheet ${sheet}`, name: sheetTitle(sheet), about: <>Sheet</>, go: () => onSheet(sheet) })),
    ...(current?.found?.cells ?? []).map(({ sheet, address, area, label, kind, value, now, unsure, trust }) => ({
      key: `cell ${sheet} ${address}`,
      name: kind === 'text' ? value : label,
      about: kind === 'text' ? <>{place(refOf(area))}</> : <><Num {...{ value, now, unsure, trust }} /> · {sheetTitle(sheet)}</>,
      go: () => (kind === 'text' ? onText : onNumber)({ area }),
    })),
  ]

  /** An Enter that still waits for its answer is forgotten with it. */
  function close() {
    setOpen(false)
    setEager(false)
  }
  function choose(hit: (typeof hits)[number] | undefined) {
    if (!hit) return
    close()
    hit.go()
  }
  useEffect(() => {
    if (!eager || !current) return
    setEager(false)
    choose(hits[0])
  }, [eager, current])

  // Pressing anything else closes it, also what does not take the focus.
  useEffect(() => {
    const pressed = (e: PointerEvent) => !root.current!.contains(e.target as Node) && close()
    const slash = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('input:not([type="range"]), textarea')) return
      e.preventDefault()
      box.current!.focus()
      box.current!.select()
    }
    document.addEventListener('pointerdown', pressed)
    document.addEventListener('keydown', slash)
    return () => {
      document.removeEventListener('pointerdown', pressed)
      document.removeEventListener('keydown', slash)
    }
  }, [])

  function key(e: KeyboardEvent) {
    const buttons = [...root.current!.querySelectorAll<HTMLButtonElement>('.hits li button')]
    if ((e.target as Element).closest('select, .funnel') && e.key !== 'Escape') return
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape' && open) {
      // Taking the focus opens it.
      box.current!.focus()
      close()
    } else if (e.key === 'ArrowDown') {
      setOpen(true)
      buttons[Math.min(at + 1, buttons.length - 1)]?.focus()
    } else if (e.key === 'ArrowUp' && at >= 0) (at ? buttons[at - 1]! : box.current!).focus()
    else if (e.key === 'Enter' && at < 0 && wanted) {
      setOpen(true)
      if (current) choose(hits[0])
      else setEager(true)
    } else return
    e.preventDefault()
  }

  const partly = current?.found?.partly
  const part = big ? 'only the first rows of each sheet were searched' : 'the search stopped early, because this file is so large'
  return (
    <div
      ref={root}
      className="finder"
      role="search"
      onKeyDown={key}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close()
      }}
    >
      <Icon name="search" />
      <input
        ref={box}
        type="search"
        placeholder="Find a word, a number or a sheet"
        aria-label="Find anything in this file"
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setEager(false)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
      />
      <button
        className="funnel"
        aria-expanded={filters && open}
        aria-label={filtered ? 'Filter, on' : 'Filter'}
        title="Search only some cells"
        onClick={() => {
          setFilters(!(filters && open))
          setOpen(true)
        }}
      >
        <Icon name="funnel" />
      </button>
      <div className="hits" hidden={!open || !(filters || (wanted && !(searching && !slow)))}>
        {filters && (
          <div className="bar">
            <ShowOnly value={only.show} onChange={(show) => setOnly({ ...(only.sheet !== undefined && { sheet: only.sheet }), ...(show && { show }) })} />
            {sheets.length > 1 && <OnSheet sheets={sheets} value={only.sheet} onChange={(sheet) => setOnly({ ...(only.show && { show: only.show }), ...(sheet !== undefined && { sheet }) })} />}
          </div>
        )}
        {hits.length > 0 && (
          <ul>
            {hits.map((hit) => (
              <li key={hit.key}>
                <button className="pair" onClick={() => choose(hit)}>
                  <span>{hit.name}</span>
                  <small className="muted">{hit.about}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div role="status" className="small muted">
          {searching && slow && <p>Searching</p>}
          {current && !current.found && <p>This could not be searched. Open the file again.</p>}
          {current?.found && !hits.length && (
            <p>{partly ? `Nothing found, but ${part}.` : words ? `Nothing here matches "${words}". Try one word, or the first digits of a number.` : 'Nothing like that in this file.'}</p>
          )}
          {current?.found?.more && <p>There are more. {words ? 'Add another word' : 'Type a word'} to narrow it down.</p>}
          {hits.length > 0 && partly && <p>{part[0]!.toUpperCase() + part.slice(1)}.</p>}
        </div>
      </div>
    </div>
  )
}
