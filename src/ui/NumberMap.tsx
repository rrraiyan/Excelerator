import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Area } from '../package/refs'
import { type CellRef, type Explained, key, type Listed, type Moves as Told, type Overview, sheetTitle, type Show } from '../types'
import { Board, curve, type Handles, type Look, type Rect } from './Board'
import { Icon } from './Icon'
import { NO_USE, TOO_LARGE } from './Moves'
import { Num } from './Num'
import { OnSheet, ShowOnly } from './Show'
import { type Behind, behindId, BOX, cellsOf, grow, type Grown, type Item, layOut, madeOf, MOST, movesOf, type Node, nodeId, type Opened, type Side } from './tree'
import { idOf, isSingle, refOf, type Step } from './views'
import { count, isErrorText, place, UNSEEN } from './words'

const SIGNS = { '+': '+', '-': '−', '*': '×', '/': '÷' }
const HEAD = 30

export type MapClient = {
  cell: (ref: CellRef, map?: true) => Promise<Explained>
  area: (sheet: string, area: Area, map?: true) => Promise<Listed>
  moves: (ref: CellRef, near?: true) => Promise<Told | null>
}
/** What one number's map was left at. */
type Kept = { opened: Opened; look?: Look }
/** By file, as its list of sheets is new for each, and then by the number in the middle. */
const left = new WeakMap<Overview['sheets'], Map<string, Kept>>()
function keptOf(sheets: Overview['sheets'], id: string) {
  let file = left.get(sheets)
  if (!file) left.set(sheets, (file = new Map()))
  let kept = file.get(id)
  if (!kept) file.set(id, (kept = { opened: { all: false, open: new Set(['made', 'moves']), shut: new Set() } }))
  return kept
}

const NOTHING: Behind = { items: [], left: 0 }

/** Reads what is behind the open boxes, one after the other, and all of them again when what they show has changed. */
function useBehind(client: MapClient, root: Area, state: string) {
  const [read, setRead] = useState<{ root?: Explained | Listed; behind: Map<string, Behind> }>({ behind: new Map() })
  const [failed, setFailed] = useState(false)
  /** What was read since `state` changed. */
  const fresh = useRef({ state, ids: new Set<string>() })
  if (fresh.current.state !== state) fresh.current = { state, ids: new Set() }
  const wanted = useRef<Grown['asked']>([])
  const runs = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  async function load(side: Side, area: Area, more: boolean | undefined): Promise<{ behind: Behind; cell?: Explained | Listed }> {
    if (!isSingle(area)) {
      // What each of its cells moves is asked for with that cell in the middle.
      if (side === 'moves' && idOf(area) === idOf(root)) return { behind: NOTHING }
      const cell = await client.area(area.sheet, area, true)
      return { behind: cellsOf(cell, more), cell }
    }
    if (side === 'moves') {
      const moves = await client.moves(refOf(area), true)
      return { behind: moves ? movesOf(moves.next) : NOTHING }
    }
    const cell = await client.cell(refOf(area), true)
    return { behind: madeOf(cell), cell }
  }

  async function run() {
    if (runs.current) return
    runs.current = true
    let found = new Map<string, Behind>()
    let top: Explained | Listed | undefined
    let shown = performance.now()
    const tell = () => {
      const [more, cell] = [found, top]
      found = new Map()
      shown = performance.now()
      if (more.size) setRead((read) => ({ ...(cell ?? read.root ? { root: (cell ?? read.root)! } : {}), behind: new Map([...read.behind, ...more]) }))
    }
    let tries = 0
    while (live.current) {
      const { ids } = fresh.current
      // The number in the middle goes first, and is needed also while both sides are folded.
      const next = [{ side: 'made' as const, area: root }, ...wanted.current].find(({ side, area }) => !ids.has(behindId(side, area)))
      if (!next) break
      const id = behindId(next.side, next.area)
      try {
        const { behind, cell } = await load(next.side, next.area, next.side === 'moves' ? true : undefined)
        ids.add(id)
        found.set(id, behind)
        if (next.side === 'made' && idOf(next.area) === idOf(root)) top = cell
        tries = 0
      } catch (error) {
        // In a big book a newer read ends this one, and it is asked for again.
        if ((error as Error).name === 'AbortError' && ++tries < 5) {
          await new Promise((resolve) => setTimeout(resolve, 200 * tries))
          continue
        }
        if (live.current) setFailed(true)
        break
      }
      if (performance.now() - shown > 60) tell()
    }
    runs.current = false
    if (live.current) tell()
  }
  /** Says which are open now. */
  const want = (asked: Grown['asked']) => {
    wanted.current = asked
    void run()
  }
  return { ...read, failed, want }
}

type Sift = { show: Show | undefined; sheet: string | undefined; text: string }
const NO_SIFT: Sift = { show: undefined, sheet: undefined, text: '' }

function fits({ label, value, now, unsure, kind, sheet, step, lit }: Item, { show, sheet: only, text }: Sift, watched: ReadonlySet<string>, side: Side | undefined) {
  if (only !== undefined && sheet !== only) return false
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const all = [label, value, now ?? '', sheet ?? ''].join(' ').toLowerCase()
  const bare = all.replace(/,/g, '')
  if (!words.every((w) => all.includes(w) || bare.includes(w.replace(/,/g, '')))) return false
  if (!show) return true
  if (!step) return false
  if (show === 'typed') return kind === 'typed'
  if (show === 'result') return kind === 'result' || (side === 'moves' && !isSingle(step.area))
  if (show === 'error') return kind !== 'text' && !unsure && isErrorText(now ?? value)
  if (show === 'changed') return !!lit || !!unsure
  return watched.has(idOf(step.area))
}

type Props = {
  overview: Overview
  client: MapClient
  root: Step
  trail: Step[]
  /** Changes with names and with what is tried. */
  state: string
  watched: ReadonlySet<string>
  onWalk: (trail: Step[]) => void
  /** Puts another number in the middle. */
  onRoot: (step: Step) => void
}

/** One number in the middle, with what it is made of on the right and what it moves on the left, opened branch by branch. */
export function NumberMap({ overview, client, root, trail, state, watched, onWalk, onRoot }: Props) {
  const kept = keptOf(overview.sheets, idOf(root.area))
  const [opened, setOpened] = useState(kept.opened)
  const [sift, setSift] = useState(NO_SIFT)
  /** What was folded while a filter shows everything. */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const [at, setAt] = useState<string>()
  const board = useRef<Handles>(null)
  const world = useRef<HTMLUListElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const { root: known, behind, failed, want } = useBehind(client, root.area, state)
  kept.opened = opened

  const sifting = !!(sift.show || sift.sheet !== undefined || sift.text.trim())
  const top: Item = useMemo(() => {
    const base = { step: root, sheet: root.area.sheet, more: true }
    if (!known) return { ...base, label: '', value: '' }
    if (!('name' in known)) return { ...base, label: `Cells ${known.address}`, value: '', small: count(known.total, 'filled cell') }
    const { name, value, now, unsure, trust, kind } = known
    return { ...base, label: name, value, kind, ...(now !== undefined && { now }), ...(unsure && { unsure }), ...(trust && { trust }), lit: now !== undefined || !!unsure }
  }, [known])
  const grown = useMemo(() => grow(top, behind, sifting ? { all: true, whole: true, open: opened.open, shut: folded } : opened), [top, behind, opened, sifting, folded])
  const { nodes, states, missing, stopped } = grown
  const places = useMemo(() => layOut(grown), [grown])
  /** Where the boxes stood before. */
  const stood = useRef(places)
  useLayoutEffect(() => {
    stood.current = places
  }, [places])
  const rectOf = (node: Node): Rect => ({ ...places.get(node.id)!, w: BOX.w, h: BOX.h })
  const rects = nodes.map(rectOf)
  useEffect(() => want(grown.asked), [grown, state])

  // The box of the open number
  const path = trail.map((s) => s.area)
  const onPath = !!path.length && idOf(path[0]!) === idOf(root.area)
  const ids = !onPath ? [] : path.length === 1 ? ['root'] : [nodeId('made', path.slice(1)), nodeId('moves', path.slice(1))]
  const picked = nodes.find((n) => ids.includes(n.id))
  const way = new Set<string>()
  for (let node = picked; node; node = node.parent) way.add(node.id)
  // It may be in a branch that is folded, or behind "more".
  const walked = ids.join()
  /** The path that was found once. What is folded after that stays folded. */
  const reached = useRef<string>(undefined)
  useEffect(() => {
    if (picked) reached.current = walked
    if (!onPath || path.length < 2 || reached.current === walked) return
    setOpened((was) => {
      const open = new Set(was.open)
      const shut = new Set(was.shut)
      for (const side of ['made', 'moves'] as const)
        for (let i = 1; i < path.length; i++) {
          const id = i === 1 ? side : nodeId(side, path.slice(1, i))
          const rest = nodes.find((n) => n.id === `${id} > rest`)
          open.add(id)
          shut.delete(id)
          if (rest) open.add(rest.id)
        }
      return { ...was, open, shut }
    })
  }, [walked, missing.length, !!picked])
  useEffect(() => {
    if (picked && picked.id !== 'root') board.current?.show([rectOf(picked)])
  }, [picked?.id])

  /** The branch that was opened last comes into view once it is read. */
  const opening = useRef<string>(undefined)
  const holding = useRef<string>('root')
  useEffect(() => {
    const id = opening.current
    if (!id) return
    const children = nodes.filter((n) => n.parent?.id === id || (id === n.side && n.parent?.id === 'root'))
    const node = nodes.find((n) => n.id === id) ?? nodes[0]!
    if (missing.length && !children.length) return
    opening.current = undefined
    // The box itself counts most, and it is the first to be seen where not all fits.
    if (children.length) board.current?.show([...children, node].map(rectOf))
    board.current?.show([rectOf(node)])
  }, [grown])

  /** Opens or folds what is behind a box, or one side of the number in the middle. */
  function toggle(node: Node, side?: Side) {
    const id = side ?? node.id
    const isOpen = side ? states[side] !== 'shut' : node.state !== 'shut'
    holding.current = node.id
    if (sifting) {
      setFolded((was) => (isOpen ? new Set(was).add(id) : new Set([...was].filter((x) => x !== id))))
      // It is shut because the map stopped there.
      if (!isOpen && !folded.has(id)) setOpened({ ...opened, open: new Set(opened.open).add(id) })
      return
    }
    const open = new Set(opened.open)
    const shut = new Set(opened.shut)
    if (isOpen) {
      open.delete(id)
      shut.add(id)
    } else {
      open.add(id)
      shut.delete(id)
      opening.current = id
    }
    setOpened({ ...opened, open, shut })
  }
  const beside = (parent: Node, side: Side) => parent.children.filter((c) => c.side === side)
  /** The box that stood for others is gone, and the first of them takes the focus. */
  const unfolding = useRef<{ parent: string; side: Side; nth: number }>(undefined)
  useEffect(() => {
    const { parent, side, nth } = unfolding.current ?? {}
    unfolding.current = undefined
    const from = parent && nodes.find((n) => n.id === parent)
    if (from) focus(beside(from, side!)[nth!])
  }, [grown])
  function press(node: Node) {
    setAt(node.id)
    if (node.rest) {
      if (node.state !== 'shut') return
      unfolding.current = { parent: node.parent!.id, side: node.side!, nth: beside(node.parent!, node.side!).indexOf(node) }
      holding.current = node.parent!.id
      return setOpened({ ...opened, open: new Set(opened.open).add(node.id) })
    }
    if (!node.item.step) return
    const steps: Step[] = []
    for (let n: Node | undefined = node; n; n = n.parent) steps.unshift(n.item.step!)
    onWalk(steps)
  }
  function everything(all: boolean) {
    holding.current = 'root'
    opening.current = undefined
    setFolded(new Set())
    setOpened({ all, open: new Set(), shut: new Set() })
    fitting.current = true
  }
  const fitting = useRef(false)
  useEffect(() => {
    if (!fitting.current) return
    board.current?.fit(rectOf(nodes[0]!))
    if (!missing.length) fitting.current = false
  }, [grown])

  // Finding
  const hits = sifting ? nodes.filter((n) => !n.rest && fits(n.item, sift, watched, n.side)) : []
  const hitIds = new Set(hits.map((n) => n.id))
  const [nth, setNth] = useState(0)
  function change(changed: Partial<Sift>) {
    setSift({ ...sift, ...changed })
    setFolded(new Set())
    setNth(0)
  }
  const sought = JSON.stringify(sift)
  // The first one comes into view once all is read, and the others by asking for the next.
  useEffect(() => {
    if (sifting && !missing.length && hits.length) board.current?.centre(rectOf(hits[0]!))
  }, [sought, missing.length > 0])
  function next() {
    if (!hits.length) return
    const to = (nth + 1) % hits.length
    setNth(to)
    board.current?.centre(rectOf(hits[to]!))
  }

  // The keys go from box to box. Only one of them is a stop for Tab.
  const stop = nodes.find((n) => n.id === at) ?? picked ?? nodes[0]!
  function focus(node: Node | undefined) {
    if (!node) return
    setAt(node.id)
    world.current!.querySelector<HTMLElement>(`[data-box="${nodes.indexOf(node)}"]`)?.focus({ preventScroll: true })
  }
  function key(e: KeyboardEvent) {
    const i = (e.target as HTMLElement).dataset.box
    const node = i === undefined ? undefined : nodes[Number(i)]
    if (!node || e.ctrlKey || e.altKey || e.metaKey) return
    const here = places.get(node.id)!
    const nextTo = (by: number) => nodes.filter((n) => places.get(n.id)!.x === here.x && (places.get(n.id)!.y - here.y) * by > 0).sort((a, b) => (places.get(a.id)!.y - places.get(b.id)!.y) * by)[0]
    /** Away from the middle opens and goes on, and towards it goes back. */
    function along(side: Side) {
      if (node!.side && node!.side !== side) return focus(node!.parent)
      const child = node!.children.find((c) => c.side === side)
      if (child) return focus(child)
      if ((node!.side ? node!.state : states[side]) === 'shut') toggle(node!, node!.side ? undefined : side)
    }
    if (e.key === 'ArrowDown') focus(nextTo(1))
    else if (e.key === 'ArrowUp') focus(nextTo(-1))
    else if (e.key === 'ArrowRight') along('made')
    else if (e.key === 'ArrowLeft') along('moves')
    else if (e.key === 'Backspace' && node.children.length) toggle(node, node.side ? undefined : 'made')
    else return
    e.preventDefault()
  }

  if (!known) return <p role="status" className="muted">{failed ? 'This could not be read. Open the file again.' : 'Drawing the map'}</p>

  const cell = 'name' in known ? known : undefined
  const big = overview.main === null
  const notes = [
    cell && states.made === 'none' && (cell.kind === 'typed' ? 'Someone typed this number. It starts here.' : cell.kind === 'result' ? 'Its formula names no other cell in this file.' : 'It is not a number that is worked out.'),
    cell && states.moves === 'none' && (big ? TOO_LARGE : NO_USE[cell.mayUse ?? 'none']),
    !cell && 'To see what one of these cells moves, press it and then Start from here.',
    overview.unseen && UNSEEN,
    stopped && `The map stops at about ${MOST} boxes. Press + on a box to go on from there.`,
    failed && 'Some of it could not be read. Open the file again.',
  ].filter(Boolean)
  const hold = nodes.find((n) => n.id === holding.current) ?? nodes[0]!
  const now = places.get(hold.id)!
  const ends = { made: rects.filter((_, i) => nodes[i]!.side === 'made' && nodes[i]!.depth === 1), moves: rects.filter((_, i) => nodes[i]!.side === 'moves' && nodes[i]!.depth === 1) }
  const head = (side: Side) => ends[side].length > 0 && <p className="side-head" style={{ transform: `translate(${ends[side][0]!.x}px, ${Math.min(...ends[side].map((r) => r.y)) - HEAD}px)`, width: BOX.w }}>{side === 'made' ? 'What it is made of' : 'What it moves'}</p>

  return (
    <section className="mapped" aria-label="The number and what it is linked to">
      <div className="bar" role="group" aria-label="Find and filter">
        <input
          ref={search}
          type="search"
          placeholder="Find on the map"
          aria-label="Find on the map"
          value={sift.text}
          onChange={(e) => change({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            next()
          }}
        />
        <ShowOnly value={sift.show} onChange={(show) => change({ show })} />
        {overview.sheets.length > 1 && <OnSheet sheets={overview.sheets} value={sift.sheet} onChange={(sheet) => change({ sheet })} />}
        {sifting && (
          <>
            {hits.length > 1 && <button onClick={next}>Next</button>}
            <button
              className="quiet"
              onClick={() => {
                change(NO_SIFT)
                // This button goes away.
                search.current?.focus()
              }}
            >
              Clear
            </button>
          </>
        )}
        <span role="status" className="small muted">
          {missing.length ? 'Reading the numbers' : sifting && (hits.length ? `${hits.length} of ${count(nodes.filter((n) => !n.rest).length, 'box').replace(/boxs$/, 'boxes')}` : 'Nothing on this map matches')}
        </span>
      </div>
      {notes.map((note) => (
        <p key={String(note)} className="small muted">
          {note}
        </p>
      ))}
      <Board
        ref={board}
        label="Map. Drag to move it. With the keyboard, the arrow keys go from box to box and open them."
        rects={[...rects, ...(['made', 'moves'] as const).flatMap((side) => (ends[side].length ? [{ x: ends[side][0]!.x, y: Math.min(...ends[side].map((r) => r.y)) - HEAD, w: BOX.w, h: 20 }] : []))]}
        strong={new Set(nodes.flatMap((n, i) => (sifting ? hitIds.has(n.id) : way.has(n.id)) ? [i] : []))}
        home={rectOf(picked ?? nodes[0]!)}
        look={kept.look}
        onLook={(look) => (kept.look = look)}
        hold={{ now, was: stood.current.get(hold.id) ?? now }}
        onKeyDown={key}
        tools={
          <>
            <button onClick={() => everything(true)}>Open all</button>
            <button onClick={() => everything(false)}>Fold all</button>
            {picked && picked.id !== 'root' && (
              <button onClick={() => onRoot(picked.item.step!)}>Start from here</button>
            )}
          </>
        }
      >
        <svg className="lines" aria-hidden="true">
          {nodes.map((n) => n.parent && <path key={n.id} className={way.has(n.id) ? 'way' : undefined} d={curve(rectOf(n.parent), rectOf(n))} />)}
        </svg>
        {head('made')}
        {head('moves')}
        <ul ref={world}>
          {nodes.map((node, i) => {
            const { x, y } = places.get(node.id)!
            const style = { transform: `translate(${x}px, ${y}px)`, width: BOX.w, height: BOX.h }
            return (
              <li key={node.id} className={node.side ? `spot ${node.side}` : 'spot'} style={style}>
                <Box node={node} i={i} picked={node === picked} faded={sifting && !hitIds.has(node.id)} hit={hitIds.has(node.id)} stop={node === stop} onPress={() => press(node)} />
                {node.id === 'root' ? (
                  (['moves', 'made'] as const).map((side) => <Knob key={side} state={states[side]} side={side} name={node.item.label} count={node.children.filter((c) => c.side === side).length} onPress={() => toggle(node, side)} />)
                ) : node.rest ? null : (
                  <Knob state={node.state} side={node.side!} name={node.item.label} count={node.children.length} onPress={() => toggle(node)} />
                )}
              </li>
            )
          })}
        </ul>
      </Board>
    </section>
  )
}

function Box({ node, i, picked, faded, hit, stop, onPress }: { node: Node; i: number; picked: boolean; faded: boolean; hit: boolean; stop: boolean; onPress: () => void }) {
  const { item, state, rest, id } = node
  const { label, value, now, unsure, trust, sign, sheet, small, lit, step } = item
  const root = id === 'root'
  const about = [root && step && isSingle(step.area) ? place(refOf(step.area)) : sheet !== undefined && (root || sheet !== node.parent?.item.sheet) && sheetTitle(sheet), small, state === 'again' && 'further up already'].filter(Boolean).join(', ')
  const kind = root ? 'root' : rest ? 'rest' : !step ? 'fixed' : item.kind === 'typed' ? 'typed-in' : item.kind === 'result' || !isSingle(step.area) ? 'result' : 'plain'
  const names = ['box', kind, picked && 'on', lit && 'lit', faded && 'faded', hit && 'hit'].filter(Boolean).join(' ')
  const inside = (
    <>
      <span className="name">
        {sign && <i className="sign">{SIGNS[sign]} </i>}
        {label}
      </span>
      {value !== '' && (
        <b className={unsure ? 'longer' : undefined}>
          <Num {...{ value, ...(now !== undefined && { now }), ...(unsure && { unsure }), ...(trust && { trust }) }} />
        </b>
      )}
      {about && <small>{about}</small>}
    </>
  )
  return (
    <button data-box={i} className={names} tabIndex={stop ? 0 : -1} title={label} aria-current={picked || undefined} aria-disabled={!step && !(rest && state === 'shut')} onClick={onPress}>
      {inside}
    </button>
  )
}

/** Opens and folds what is behind a box. With the keyboard, the arrow keys do it. */
function Knob({ state, side, name, count, onPress }: { state: Node['state']; side: Side; name: string; count: number; onPress: () => void }) {
  if (state === 'none' || state === 'again') return null
  const open = state !== 'shut'
  return (
    <button className={`knob ${side}`} tabIndex={-1} aria-expanded={open} aria-label={`${side === 'made' ? 'What it is made of' : 'What it moves'}: ${name}`} title={open ? 'Fold' : 'Open'} onClick={onPress}>
      <Icon name={open ? 'minus' : 'plus'} />
      {!open && count > 0 && count}
    </button>
  )
}
