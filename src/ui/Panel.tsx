import { useEffect, useRef, useState } from 'react'
import { type Area, columnLetters } from '../package/refs'
import { key, type CellRef, type Check, type Explained, type Listed, type Moves as Told, sheetTitle, type Used } from '../types'
import type { Answer } from './answers'
import { Breakdown } from './Breakdown'
import { Fold } from './Fold'
import { Icon } from './Icon'
import { Moves } from './Moves'
import { Note } from './Note'
import { Num } from './Num'
import type { Tries } from './tries'
import { TryIt } from './TryIt'
import { idOf, isSingle, refOf, type Step } from './views'
import { count, listedUpTo, place, stated } from './words'

/** More copies than this are counted. */
const MAX_COPIES = 3

const addressOf = (a: Area) => columnLetters(a.c1) + a.r1
/** What a step is called before its answer is there. */
const nameless = (a: Area, answer: Answer | undefined) => (isSingle(a) ? (answer?.cell?.name ?? addressOf(a)) : `Cells ${answer?.block?.address ?? addressOf(a)}`)
/** Wide numbers are set smaller, so that they stay on one line. */
export const sizeOf = (text: string) => (text.length > 24 ? 'longer' : text.length > 15 ? 'long' : undefined)

const Shown = ({ cell: { value, now, unsure, trust } }: { cell: Explained }) => <Num {...{ value, now, unsure, trust }} />

function where({ kind }: Explained, area: Area) {
  const at = place(refOf(area))
  return kind === 'result' ? `Worked out on ${at}` : kind === 'typed' ? `Typed on ${at}` : kind === 'text' ? `Text on ${at}` : `Empty cell on ${at}`
}

/** Cells and blocks that can be opened, each with what it shows. */
function CellList({ items, aim, onOpen }: { items: Used[]; aim: boolean; onOpen: (step: Step) => void }) {
  return (
    <ul className={aim ? 'list aim' : 'list'}>
      {items.map(({ label, address, area, value, now, unsure, rough, trust }) => (
        <li key={address}>
          <button onClick={() => onOpen({ area })}>
            <span className="pair">
              <span>
                {label}
                {label !== address && <small className="address"> {address}</small>}
                {trust && trust !== 'matched' && !unsure && <small>{stated(trust)}</small>}
                {rough && <small>Shown without its Excel format</small>}
              </span>
              <b>
                <Num {...{ value, now, unsure, trust }} />
              </b>
            </span>
            <Icon name="next" />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The path to a number, and the number itself. */
export function NumberCard({ trail, answers, level: Name, onWalk }: { trail: Step[]; answers: Map<string, Answer>; level: 'h1' | 'h2' | 'h3'; onWalk: (trail: Step[]) => void }) {
  const { area, via = [] } = trail.at(-1)!
  const answer = answers.get(idOf(area))
  const { cell, block } = answer ?? {}
  const copies = via.map(place)
  return (
    <div>
      {trail.length > 1 && (
        <ol className="path" aria-label="How you got here">
          {trail.slice(0, -1).map((step, i) => {
            const answer = answers.get(idOf(step.area))
            return (
              <li key={i}>
                <button className="pair" onClick={() => onWalk(trail.slice(0, i + 1))}>
                  <span>{nameless(step.area, answer)}</span>
                  {answer?.cell && (
                    <b>
                      <Shown cell={answer.cell} />
                    </b>
                  )}
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {/* Its key gives each number its own card, so that a new one is seen to arrive. */}
      <div className="now" key={idOf(area)}>
        <Name tabIndex={-1}>{nameless(area, answer)}</Name>
        {cell && cell.kind !== 'empty' && (
          <strong className={cell.number ? sizeOf(cell.now ?? cell.value) : 'words'}>
            <Shown cell={cell} />
          </strong>
        )}
        {cell && <p className="small">{where(cell, area)}</p>}
        {copies.length > 0 && <p className="small">Copied to {copies.length > MAX_COPIES ? listedUpTo(copies, MAX_COPIES) : listedUpTo(copies, copies.length)}</p>}
        {cell?.rough && <p className="small">Shown without its Excel format</p>}
        {block && (
          <p className="small">
            {block.total ? count(block.total, 'filled cell') : 'No filled cells'}
            {block.partly && ' in the first rows'} on {sheetTitle(area.sheet)}
          </p>
        )}
      </div>
    </div>
  )
}

type Props = {
  trail: Step[]
  answers: Map<string, Answer>
  failed: string | undefined
  /** The checks that were not looked at yet. */
  left: Check[]
  notes: Record<string, string>
  tries: Tries
  /** What the tour points at. */
  aim: string | undefined
  /** The number takes the place of the page, and so has the heading of it. */
  alone: boolean
  /** Its sheet is on the page beside it. */
  onItsSheet: boolean
  /** The map is on the page. */
  onMap: boolean
  /** Whether what it moves shows, in place of what it is made of. */
  show: 'made' | 'moves'
  onShow: (show: 'made' | 'moves') => void
  moves: Told | null | undefined
  /** Some links between cells cannot be seen. */
  unseen: boolean
  /** Undefined where there is nothing to watch for, as no number can be tried. */
  watching: boolean | undefined
  onWatch: (on: boolean) => void
  onMapPage: () => void
  onWalk: (trail: Step[]) => void
  /** Folds this side away, where it stands beside the page. */
  onFold: (() => void) | undefined
  /** The tour points into it, so its cards are open. */
  forced: boolean
  onBack: () => void
  onClose: () => void
  onSheet: () => void
  /** Whether the device did not keep the note of this number. */
  isUnsaved: (id: string) => boolean
  onNote: (id: string, text: string) => void
  /** An empty name takes the correction away. False when the device did not keep it. */
  onRename: (ref: CellRef, name: string) => Promise<boolean>
}

/** The number that is open: the path to it, what it is made from, and what else is known of it. */
export function Panel({ trail, answers, failed, left, notes, isUnsaved, tries, aim, alone, onItsSheet, onMap, show, onShow, moves, unseen, watching, onWatch, onMapPage, onWalk, onFold, forced, onBack, onClose, onSheet, onNote, onRename }: Props) {
  const { area } = trail.at(-1)!
  const id = idOf(area)
  const { cell, block } = answers.get(id) ?? {}
  const check = cell && left.flatMap((c) => c.refs).find((ref) => key(ref) === id)
  const Name = alone ? 'h1' : 'h2'
  const level = alone ? 'h2' : 'h3'
  const Heading = level
  const Box = alone ? 'main' : 'aside'
  const open = (step: Step) => onWalk([...trail, step])
  /** A number that can be made of others, or move them. */
  const linked = cell?.kind === 'typed' || cell?.kind === 'result'
  const tried = cell?.now !== undefined || cell?.unsure
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    box.current!.scrollTop = 0
  }, [trail])

  return (
    <Box ref={box} className="panel" aria-label="About this number">
      <header>
        <button className="quiet" onClick={onBack}>
          <Icon name="back" />
          <span>Back</span>
        </button>
        <span className="row">
        {onFold && (
          <button className="close fold" aria-label="Fold the details" title="Fold the details" onClick={onFold}>
            <Icon name="foldRight" />
          </button>
        )}
        <button className="close" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        </span>
      </header>

      <NumberCard trail={trail} answers={answers} level={Name} onWalk={onWalk} />
      <p role="status" className={failed || !(cell || block) ? 'muted' : 'vh'}>
        {failed ?? (cell || block ? '' : 'Reading the rows')}
      </p>

      {check && (
        <p className="note">
          <Icon name="alert" />
          <span>
            {check.why} {check.act}
          </span>
        </p>
      )}
      {cell?.trust && tried && (
        <p className="small" data-testid="state">
          Only a try. Your file is not changed.
        </p>
      )}
      {cell?.trust && !tried && (
        <p className={cell.trust === 'matched' ? 'ok small' : 'note'} data-testid="state">
          <Icon name={cell.trust === 'matched' ? 'check' : 'alert'} />
          <span>{stated(cell.trust)}</span>
        </p>
      )}

      {linked && (
        <div className="tabs" role="group" aria-label="What to show">
          <button aria-pressed={show === 'made'} onClick={() => onShow('made')}>
            What it’s made of
          </button>
          <button aria-pressed={show === 'moves'} onClick={() => onShow('moves')}>
            What it moves
          </button>
          {watching !== undefined && (
            <button className="watch" aria-pressed={watching} onClick={() => onWatch(!watching)}>
              <Icon name="eye" />
              Watch
            </button>
          )}
        </div>
      )}
      {cell && (show === 'made' || !linked) && <Made cell={cell} level={level} aim={aim === 'follow'} onOpen={open} />}
      {cell && <TryIt key={`try ${id}`} forced={forced} aim={aim === 'try'} cell={cell} at={refOf(area)} tries={tries} level={level} onAll={() => onShow('moves')} />}
      {linked && show === 'moves' && <Moves moves={moves} unseen={unseen} mayUse={cell?.mayUse} level={level} onOpen={open} />}
      {block && block.cells.length > 0 && (
        <section className="stack">
          <Fold id="cells" title="The cells in it" level={Heading} forced={forced}>
          <CellList items={block.cells} aim={aim === 'follow'} onOpen={open} />
          <Rest block={block} />
          </Fold>
        </section>
      )}

      {(!onMap || !onItsSheet) && (
        <div className="row both">
          {!onMap && linked && (
            <button onClick={onMapPage}>
              <Icon name="map" />
              See it on the map
            </button>
          )}
          {!onItsSheet && <button onClick={onSheet}>Show it on its sheet</button>}
        </div>
      )}

      {cell && (
        <div key={`folds ${id}`}>
          {cell.formula !== undefined && (
            <Fold id="formula" title="The Excel formula" level={level} shut>
              {cell.steps && cell.sentence && <p>{cell.sentence}</p>}
              <code>={cell.formula}</code>
            </Fold>
          )}
          <Note about="this number" saved={Object.hasOwn(notes, id) ? notes[id]! : ''} unsaved={isUnsaved(id)} onSave={(text) => onNote(id, text)} />
          <Naming cell={cell} onRename={(name) => onRename(refOf(area), name)} />
        </div>
      )}
    </Box>
  )
}

function Rest({ block: { cells, total, partly } }: { block: Listed }) {
  if (total > cells.length)
    return (
      <p className="small muted">
        and {(total - cells.length).toLocaleString('en')} more {partly ? 'in the first rows' : 'on the sheet'}
      </p>
    )
  return partly ? <p className="small muted">These are the cells in the first rows.</p> : null
}

/** What a cell is made from: lines that lead to it, or else a sentence and the cells it uses, or where it starts. */
function Made({ cell, level: Heading, aim, onOpen }: { cell: Explained; level: 'h2' | 'h3'; aim: boolean; onOpen: (step: Step) => void }) {
  const { kind, filled, steps, sentence, parts } = cell
  if (kind === 'typed')
    return (
      <p>
        <strong>This is where it starts.</strong> Someone typed this {cell.number ? 'number' : 'value'}, so there is nothing further back.
      </p>
    )
  if (kind !== 'result') return <p>{kind === 'text' ? 'This cell holds text, not a number.' : 'There is nothing in this cell.'}</p>
  if (steps) return <Breakdown steps={steps} total={cell} level={Heading} aim={aim} onOpen={onOpen} />
  return (
    <>
      {filled ? (
        <p>
          {filled.table ? 'Filled by a what-if table in Excel.' : 'Filled by the formula in'}{' '}
          <button className="chip" onClick={() => onOpen({ area: filled.area })}>
            {filled.address}
          </button>
        </p>
      ) : (
        <p>{sentence ?? 'We cannot put this formula in plain words.'}</p>
      )}
      {parts.length > 0 && (
        <section className="stack">
          <Fold id="made" title="It uses these cells" level={Heading} forced={aim}>
            <CellList items={parts} aim={aim} onOpen={onOpen} />
          </Fold>
        </section>
      )}
    </>
  )
}

function Naming({ cell: { name, from }, onRename }: { cell: Explained; onRename: (name: string) => Promise<boolean> }) {
  const input = useRef<HTMLInputElement>(null)
  /** The name the cell had before it was last changed here. */
  const [before, setBefore] = useState<string>()
  const [kept, setKept] = useState(true)
  // A new name, also from another tab, is what there is to correct.
  useEffect(() => {
    input.current!.value = name
  }, [name])
  async function rename(next: string) {
    setBefore(name)
    setKept(await onRename(next))
  }
  return (
    <details>
      <summary>Is the name wrong?</summary>
      <p className="small muted">
        {from === 'yours'
          ? 'This is your name for the cell.'
          : from === 'nearby'
            ? 'We take names from the text next to the cell. Type a better one and it is used everywhere here.'
            : 'We found no text next to this cell, so it goes by its address. Type a name and it is used everywhere here.'}
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void rename(input.current!.value)
        }}
      >
        <input ref={input} className="field" aria-label="Name of this number" defaultValue={name} />
        <div className="row">
          <button>Save this name</button>
          {from === 'yours' && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                // This button goes away with the name.
                void rename('').then(() => input.current?.focus())
              }}
            >
              Use the name from the file
            </button>
          )}
        </div>
      </form>
      <p role="status" className="small muted saving">
        {before !== undefined && name !== before ? `Name now: ${name}. ` : ''}
        {!kept && 'Could not be saved on this device.'}
      </p>
    </details>
  )
}
