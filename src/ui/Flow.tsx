import { useMemo, useRef, useState } from 'react'
import { type Overview, sheetTitle } from '../types'
import { Board, curve, type Handles, type Look, type Rect } from './Board'
import { lanesOf } from './lanes'
import { KINDS, listedUpTo, neighbours, type Sheet, UNSEEN } from './words'

/** More sheets of one column than this are shown when asked, and then beside each other. */
const LANE = 12
/** More names than this are counted. The page of the sheet has them all. */
const NAMES = 5
/** More lines than this are drawn only for the chosen sheet. */
const LINES = 250
const BOX = { w: 200, h: 60, gapX: 72, gapY: 12, head: 34 }

type Props = {
  overview: Overview
  pick: string | undefined
  /** The groups shown whole. */
  all: string[]
  onPick: (sheet: string) => void
  onAll: (kind: string) => void
  onOpen: (sheet: string) => void
}

const looks = new WeakMap<Overview['sheets'], Look>()

/** Sheets that no other one uses, as a list. */
function Apart({ overview: { sheets, unseen }, all, onAll, onOpen }: Pick<Props, 'overview' | 'all' | 'onAll' | 'onOpen'>) {
  const shown = sheets.length <= LANE || all.includes('alone') ? sheets : sheets.slice(0, LANE)
  return (
    <section className="stack" aria-label="The sheets">
      <h2>The sheets</h2>
      <p className="muted">{sheets.length > 1 ? `${unseen || sheets.some((s) => s.named) ? 'We see no sheet that uses another' : 'No sheet uses another'}. Press one to open it.` : 'This file has one sheet.'}</p>
      {unseen && sheets.length > 1 && <p className="muted">{UNSEEN}</p>}
      <ul className="apart">
        {shown.map(({ name, kind, hidden }) => (
          <li key={name}>
            <button className={`box ${kind}`} onClick={() => onOpen(name)}>
              <span>{sheetTitle(name)}</span>
              {hidden && <small> Hidden</small>}
            </button>
          </li>
        ))}
      </ul>
      {shown.length < sheets.length && (
        <button className="quiet" onClick={() => onAll('alone')}>
          Show all {sheets.length}
        </button>
      )}
    </section>
  )
}

/** The sheets from typed numbers to results, and what the chosen one is linked to. */
export function Flow(props: Props) {
  return props.overview.links.length ? <SheetMap {...props} /> : <Apart {...props} />
}

function SheetMap({ overview, pick, all, onPick, onAll, onOpen }: Props) {
  const { sheets, links, unseen } = overview
  const { uses, usedBy } = neighbours(overview, pick ?? '')
  const [used, using] = [new Set(uses), new Set(usedBy)]
  const [text, setText] = useState('')
  const board = useRef<Handles>(null)
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const isHit = (name: string) => words.length > 0 && words.every((w) => name.toLowerCase().includes(w))
  const hits = sheets.filter((s) => isHit(s.name))
  const lanes = useMemo(() => lanesOf(overview), [overview.sheets, overview.links])

  const places = new Map<string, Rect>()
  let x = 0
  const drawn = lanes.map(({ kind, sheets: group }, i) => {
    const whole = group.length <= LANE || all.includes(kind)
    // The chosen sheet always shows, and so does one that is searched for.
    const shown = whole ? group : group.filter((s, i) => i < LANE || s.name === pick || isHit(s.name))
    const first = lanes.findIndex((l) => l.kind === kind) === i
    const own = { kind, shown, x, total: group.length, whole, title: first ? KINDS.find(([k]) => k === kind)![1] : undefined }
    const deep = Math.max(LANE + 1, Math.ceil(Math.sqrt(shown.length)))
    shown.forEach((s, n) => places.set(s.name, { x: x + Math.floor(n / deep) * (BOX.w + BOX.gapY), y: (n % deep) * (BOX.h + BOX.gapY), w: BOX.w, h: BOX.h }))
    x += (Math.floor((shown.length - 1) / deep) + 1) * (BOX.w + BOX.gapY) - BOX.gapY + BOX.gapX
    return { ...own, below: Math.min(shown.length, deep) * (BOX.h + BOX.gapY) }
  })
  // Shorter columns stand beside the middle of the tallest.
  const tallest = Math.max(...drawn.map((l) => l.below))
  for (const lane of drawn) for (const s of lane.shown) places.get(s.name)!.y += Math.min(260, (tallest - lane.below) / 2)
  const topOf = (lane: (typeof drawn)[number]) => Math.min(260, (tallest - lane.below) / 2)

  const pairs = links.filter((l) => l.from !== l.to && places.has(l.from) && places.has(l.to))
  const isPicked = (l: { from: string; to: string }) => l.from === pick || l.to === pick
  const lines = pairs.length > LINES ? pairs.filter(isPicked) : [...pairs.filter((l) => !isPicked(l)), ...pairs.filter(isPicked)]
  const rects = [...places.values(), ...drawn.map((l) => ({ x: l.x, y: topOf(l) - BOX.head, w: BOX.w, h: l.whole ? 10 : l.below + 50 + BOX.head }))]

  function box({ name, kind, hidden }: Sheet) {
    const tie = name === pick ? 'Selected' : used.has(name) && using.has(name) ? 'Each uses the other' : used.has(name) ? 'It uses this' : using.has(name) ? 'Uses it' : undefined
    const { x, y } = places.get(name)!
    return (
      <li key={name} className="spot" style={{ transform: `translate(${x}px, ${y}px)`, width: BOX.w, height: BOX.h }}>
        <button
          className={['box', kind, name === pick ? 'on' : tie ? 'tied' : 'off', words.length > 0 && (isHit(name) ? 'hit' : 'faded')].filter(Boolean).join(' ')}
          title={sheetTitle(name)}
          aria-pressed={name === pick}
          onClick={() => onPick(name)}
        >
          <span className="name">{sheetTitle(name)}</span>
          {(tie || hidden) && <small> {[tie, hidden && (tie ? 'hidden' : 'Hidden')].filter(Boolean).join(', ')}</small>}
        </button>
      </li>
    )
  }

  /** What the chosen sheet uses, and what uses it. Where a link can be missing, only what we see. */
  function tell() {
    const name = <strong>{sheetTitle(pick!)}</strong>
    const unsure = unseen || sheets.find((s) => s.name === pick)?.named
    const [from, to] = [uses, usedBy].map((names) => listedUpTo(names.map(sheetTitle), NAMES))
    if (from && to) return <>{name} uses {from}, and is used by {to}.</>
    if (from) return <>{name} uses {from}. {unsure ? 'We see no sheet that uses it.' : 'No other sheet uses it.'}</>
    if (to) return unsure ? <>{name} is used by {to}. We see no sheet that it uses.</> : <>{name} uses no other sheet and is used by {to}.</>
    return unsure ? <>We see no link between {name} and another sheet.</> : <>{name} is not linked to any other sheet.</>
  }

  const chosen = pick === undefined ? undefined : places.get(pick)
  return (
    <section className="mapped" aria-label="How the sheets fit together">
      <h2 className="vh">How the sheets fit together</h2>
      <p className="muted small">{lanes.filter((l) => l.kind !== 'alone').length > 1 ? 'Follow the lines from what was typed in to the results. ' : ''}Press a sheet to see what it is linked to.</p>
      {unseen && <p className="muted small">{UNSEEN}</p>}
      <div className="bar">
        <input
          type="search"
          placeholder="Find a sheet"
          aria-label="Find a sheet on the map"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            const found = e.key === 'Enter' && hits[0]
            if (!found) return
            e.preventDefault()
            onPick(found.name)
            board.current?.centre(places.get(found.name)!)
          }}
        />
        <span role="status" className="small muted">
          {words.length > 0 && (hits.length ? `${hits.length} of ${sheets.length} sheets` : 'No sheet matches')}
        </span>
        {pick !== undefined && (
          <div className="tell">
            <p role="status" className="small">
              {tell()}
            </p>
            <button onClick={() => onOpen(pick)}>Open {sheetTitle(pick)}</button>
          </div>
        )}
      </div>
      <Board ref={board} label="Map of the sheets. Drag to move it." rects={rects} strong={new Set([...places.keys()].flatMap((name, i) => (name === pick || used.has(name) || using.has(name) ? [i] : [])))} home={chosen ?? rects[0]!} look={looks.get(sheets)} onLook={(look) => looks.set(sheets, look)}>
        <svg className="lines" aria-hidden="true">
          {lines.map((l) => (
            <path key={JSON.stringify([l.from, l.to])} className={isPicked(l) ? 'way' : undefined} d={curve(places.get(l.from)!, places.get(l.to)!)} />
          ))}
        </svg>
        {drawn.map((lane, i) => (
          <div key={i} role="group" aria-label={lane.title ?? 'Working out, further on'}>
            {lane.title && (
              <h3 className="side-head" style={{ transform: `translate(${lane.x}px, ${topOf(lane) - BOX.head}px)`, width: BOX.w }}>
                {lane.title}
              </h3>
            )}
            <ul>{lane.shown.map(box)}</ul>
            {!lane.whole && (
              <button className="quiet spot" style={{ transform: `translate(${lane.x}px, ${topOf(lane) + lane.below}px)` }} onClick={() => onAll(lane.kind)}>
                Show all {lane.total}
              </button>
            )}
          </div>
        ))}
      </Board>
    </section>
  )
}
