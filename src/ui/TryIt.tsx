import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { type CellRef, type Explained, type Input, key, sheetTitle, type Target, type Untried } from '../types'
import { Fold } from './Fold'
import { Icon } from './Icon'
import { Num } from './Num'
import { digitsIn, digitsOf, less, more, near, readNumber, scaleOf, written } from './numbers'
import type { Effect, Tries, Trying } from './tries'
import { idOf, refOf, type Step } from './views'
import { count, listedUpTo } from './words'

export const WHY: Record<Exclude<Untried, 'unused'>, string> = {
  big: 'This file is too large to try other numbers here.',
  missing: 'The calculator could not be loaded. Load this page again to try other numbers.',
  failed: 'This file could not be worked out here, so other numbers cannot be tried.',
  slow: 'This file takes long to work out, so other numbers cannot be tried here.',
  unconfirmed: 'We could not confirm any result in this file, so other numbers cannot be tried here.',
  rounded: 'This file rounds every number to what it shows, so other numbers cannot be tried here.',
}
/** `other`: a name counts too, and is most often made for one of these. */
const UNUSED = {
  none: 'No formula uses this number, so changing it changes nothing else.',
  other: 'No formula uses this number, but a chart, a list of choices or a colour rule may.',
  unseen: 'We see no formula that uses this number, but a link may be missing here.',
}
/** Steps that Page Up and Page Down take on the slider. */
const PAGE = 10

/** Tries a number about a tenth larger, for the tour. */
export function tryAnother({ name, value: text, tryable }: Explained, ref: CellRef, tries: Tries) {
  const { value: own, percent = false } = tryable!
  const digits = digitsOf(text, own, percent)
  const scale = scaleOf(own, digits, percent)
  const now = tries.edits.get(key(ref))?.value ?? own
  const larger = scale ? near(scale, own * 1.1) : percent ? 0.01 : 1
  tries.set({ ref, name, value: larger !== now ? larger : scale ? more(scale, now) : now * 2, digits, percent }, own)
}

/** Watched numbers named in one line, or shown above a page. */
const NAMED = 3
const CHIPS = 6

type Props = { /** The tour points here. */ aim: boolean; /** Open, whatever was chosen. */ forced?: boolean; cell: Explained; at: CellRef; tries: Tries; level: 'h2' | 'h3'; /** Lists all that the number moves. */ onAll: () => void }

/** Tries other numbers in place of a typed one, or says why that cannot be done. */
export function TryIt({ aim, forced, cell, at, tries, level: Heading, onAll }: Props) {
  const { tryable, untried, mayUse = 'none' } = cell
  const unused = <p>{UNUSED[mayUse]}</p>
  if (untried === 'unused') return unused
  if (untried) return <p>{WHY[untried]}</p>
  if (!tryable) return null
  const effect = tries.effectOf(key(at))
  if (!effect) return <p role="status" className="small muted">{tries.slow && 'Working it out'}</p>
  if (!effect.targets.length) return unused
  return (
    <section className={aim ? 'try aim' : 'try'}>
      <Fold id="try" title="Try a different number" level={Heading} forced={aim || !!forced}>
        <Controls cell={cell} own={tryable} at={at} tries={tries} effect={effect} onAll={onAll} />
      </Fold>
    </section>
  )
}

type QuickProps = { /** Typed numbers that move a main result, and the one that is chosen. */ inputs: Input[]; picked: Input; onPick: (id: string) => void; tries: Tries; read: (ref: CellRef) => Promise<Explained>; /** Rises when names change. */ version: number; /** The results are on the page, beside it where there is room. */ beside: boolean; onAll: () => void }

/** Tries a number beside the results, before anything is opened. */
export function Quick({ inputs, picked, onPick, tries, read, version, beside, onAll }: QuickProps) {
  const at = refOf(picked.area)
  const id = key(at)
  const [known, setKnown] = useState<{ id: string; cell: Explained }>()
  useEffect(() => {
    let live = true
    read(at).then(
      (cell) => live && setKnown({ id, cell }),
      // The page says it when the worker is gone.
      () => {},
    )
    return () => {
      live = false
    }
  }, [id, version])
  const names = inputs.map((input) => input.label)
  const cell = known?.id === id ? known.cell : undefined
  const effect = tries.effectOf(id)
  return (
    <section className="try quick" aria-label="What if?">
      <Fold id="quick" title="What if this changed?">
        <select className="field" aria-label="Number to change" value={id} onChange={(e) => onPick(e.target.value)}>
          {inputs.map(({ area, sheet, address, label }) => (
            <option key={idOf(area)} value={idOf(area)}>
              {label}
              {names.indexOf(label) !== names.lastIndexOf(label) && ` (${address} on ${sheetTitle(sheet)})`}
            </option>
          ))}
        </select>
        <div className="stack hold">{cell?.tryable && effect && <Controls key={id} beside={beside} cell={cell} own={cell.tryable} at={at} tries={tries} effect={effect} onAll={onAll} />}</div>
      </Fold>
    </section>
  )
}

type ControlsProps = { cell: Explained; own: { value: number; percent?: boolean }; at: CellRef; tries: Tries; effect: Effect; /** The results stand beside it, where there is room. */ beside?: boolean; onAll: () => void }

/** The box, the slider, and what follows from them. */
function Controls({ cell, own: { value: own, percent = false }, at, tries, effect, beside, onAll }: ControlsProps) {
  const { mayUse, name } = cell
  const id = useId()
  const box = useRef<HTMLInputElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  /** Where the slider was on the screen when it was pressed, for as long as it is held. */
  const heldAt = useRef<number>(undefined)
  /** What stands in the box while it is typed in, or could not be read. */
  const [typed, setTyped] = useState<string>()
  const [wrong, setWrong] = useState(false)
  // The old values that appear above the slider need room. While it is held, it stays under the finger.
  useLayoutEffect(() => {
    if (heldAt.current === undefined || !slider.current) return
    const moved = slider.current.getBoundingClientRect().top - heldAt.current
    if (!moved) return
    let frame = slider.current.parentElement
    while (frame && !(frame.scrollHeight > frame.clientHeight && /auto|scroll/.test(getComputedStyle(frame).overflowY))) frame = frame.parentElement
    ;(frame ?? document.documentElement).scrollBy({ top: moved, behavior: 'instant' })
  })
  const { targets, nearest, moved, unsure = 0 } = effect
  const reached = new Set(targets.map((t) => idOf(t.area)))
  /** Watched, and not linked to this number. */
  const still = tries.watched.filter((t) => !reached.has(idOf(t.area)) && idOf(t.area) !== key(at)).map((t) => t.label)

  const digits = digitsOf(cell.value, own, percent)
  const scale = scaleOf(own, digits, percent)
  const trying = tries.edits.get(key(at))
  const value = trying?.value ?? own
  const text = trying ? written(value, trying.digits, percent) : written(own, digits, percent)
  const names = targets.map((t) => t.label)
  /** It is the file's own again, and the results still have to follow. */
  const leaving = !trying && tries.shown.has(key(at))

  function put(value: number, places = digits) {
    setTyped(undefined)
    setWrong(false)
    if (value !== (trying?.value ?? own)) tries.set({ ref: at, name, value, digits: places, percent } satisfies Trying, own)
  }
  function leave() {
    if (typed === undefined) return
    const read = readNumber(typed, percent)
    if (read === undefined) return setWrong(true)
    // As many digits as were typed, where that is more than the cell shows.
    put(read, Math.max(digits, digitsIn(read, percent)))
  }

  return (
    <>
      <p role="status" className="small muted">
        {leaving ? (tries.clearing ? 'Putting everything back' : 'Putting it back') : tries.slow && 'Working it out'}
      </p>
      <div className={scale ? 'set' : undefined}>
        {scale && (
          <button aria-label="Less" onClick={() => put(less(scale, value))}>
            −
          </button>
        )}
        <input
          ref={box}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={`${name}, number to try`}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? id : undefined}
          value={typed ?? text}
          onChange={(e) => {
            setTyped(e.target.value)
            setWrong(false)
          }}
          onBlur={leave}
          onKeyDown={(e) => e.key === 'Enter' && leave()}
        />
        {scale && (
          <button aria-label="More" onClick={() => put(more(scale, value))}>
            +
          </button>
        )}
      </div>
      {wrong && (
        <p id={id} role="alert">
          Type a number, such as 1,250.5
        </p>
      )}
      {scale && (
        <input
          ref={slider}
          type="range"
          onPointerDown={(e) => (heldAt.current = e.currentTarget.getBoundingClientRect().top)}
          onPointerUp={() => (heldAt.current = undefined)}
          onPointerCancel={() => (heldAt.current = undefined)}
          min={scale.low}
          max={scale.high}
          step="any"
          aria-label={`Try another number for ${name}`}
          aria-valuetext={text}
          value={value}
          onChange={(e) => put(near(scale, Number(e.target.value)))}
          onKeyDown={(e) => {
            const steps = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: PAGE, PageDown: -PAGE }[e.key]
            if (!steps) return
            e.preventDefault()
            let to = Math.min(scale.high, Math.max(scale.low, value))
            for (let i = 0; i < Math.abs(steps); i++) to = steps > 0 ? more(scale, to) : less(scale, to)
            put(Math.min(scale.high, Math.max(scale.low, to)))
          }}
        />
      )}
      {nearest && <p className="small">{tries.watched.length ? 'None of the numbers you are watching moves with this one. The nearest that do:' : 'You are not watching any number. The nearest that move with this one:'}</p>}
      <ul className={beside && !nearest ? 'effects beside' : 'effects'} aria-live="polite">
        {targets.map(({ sheet, address, label, value, now, unsure, trust, rough }) => (
          <li key={`${sheet} ${address}`} className="pair">
            <span>
              {label}
              {names.indexOf(label) !== names.lastIndexOf(label) && <small className="address"> {address} on {sheetTitle(sheet)}</small>}
              {rough && <small>Shown without its Excel format</small>}
            </span>
            <b>
              <Num {...{ value, now, unsure, trust }} />
            </b>
          </li>
        ))}
      </ul>
      {!nearest && still.length > 0 && (
        <p className="small muted">
          {listedUpTo(still, NAMED)} {still.length === 1 ? 'does' : 'do'} not move with it{mayUse === 'unseen' && ', as far as we can see'}.
        </p>
      )}
      {trying && !moved && !unsure && !tries.slow && tries.shown.has(key(at)) && <p className="small">Nothing moved this time. Try a bigger change.</p>}
      {moved + unsure > 0 && (
        <p className="small">
          {moved ? `${count(moved, 'number')} moved in all` : `Excel may show something else in ${count(unsure, 'number')}`}
          {moved > 0 && unsure > 0 && `, and Excel may show something else in ${unsure.toLocaleString('en')} more`}.{' '}
          <button className="quiet inline" onClick={onAll}>
            See {moved + unsure === 1 ? 'it' : 'them all'}
          </button>
        </p>
      )}
      {tries.cannot && <p role="alert">{tries.cannot}</p>}
      <div className="row">
        {!tries.cannot && <p className="small">Only a try. Your file is not changed.</p>}
        {(trying || wrong) && (
          <button
            onClick={() => {
              put(own)
              // This button goes away.
              box.current!.focus()
            }}
          >
            <Icon name="back" />
            Put it back
          </button>
        )}
      </div>
    </>
  )
}

/** Names what is tried, on the pages that do not say it by themselves. `names` has the names that changed since. `listed`: the watched numbers are on the page. */
export function TryingBar({ tries, names, listed, onNumber, onClear }: { tries: Tries; names: Map<string, string>; listed: boolean; onNumber: (step: Step) => void; onClear: () => void }) {
  const all = [...tries.edits].map(([id, trying]) => ({ ...trying, name: names.get(id) ?? trying.name }))
  if (!all.length && !tries.cannot && !tries.clearing) return null
  const moved = tries.watched.filter((t: Target) => t.now !== undefined || t.unsure)
  return (
    <div className="trying">
      <p role="status">
        {tries.cannot ?? (tries.clearing && 'Putting everything back')}
        {!tries.cannot && !tries.clearing && (
          <>
            <strong>Trying: </strong>
            {all.length > 2 ? `${all.length} different numbers` : all.map((t) => `${t.name} ${written(t.value, t.digits, t.percent)}`).join(' and ')}. Your file is not changed.
          </>
        )}
        {tries.slow && !tries.clearing && <span className="small muted"> Working it out</span>}
      </p>
      {all.length > 0 && (
        <button onClick={onClear}>
          <Icon name="back" />
          Put everything back
        </button>
      )}
      {!listed && all.length > 0 && moved.length > 0 && (
        <ul className="chips" aria-label="Numbers you are watching">
          {moved.slice(0, CHIPS).map((t) => (
            <li key={idOf(t.area)}>
              <button className="chip" onClick={() => onNumber({ area: t.area })}>
                <span>{t.label}</span>
                <b>
                  <Num {...t} />
                </b>
              </button>
            </li>
          ))}
          {moved.length > CHIPS && <li className="small">and {moved.length - CHIPS} more</li>}
        </ul>
      )}
    </div>
  )
}
