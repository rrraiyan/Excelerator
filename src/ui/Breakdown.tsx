import { useMemo } from 'react'
import type { Breakdown as Steps, Explained, Line, Sign } from '../types'
import { Fold } from './Fold'
import { Icon } from './Icon'
import { Num } from './Num'
import type { Step } from './views'
import { stated } from './words'

const MARKS: Record<Sign, [mark: string, spoken: string]> = { '+': ['+', 'plus'], '-': ['−', 'minus'], '*': ['×', 'times'], '/': ['÷', 'divided by'] }

/** Longer names than this are not repeated above the lines. */
const LONG_NAME = 45

/** What was done with the lines, above them. */
export function headingOf({ how, lines }: Steps) {
  const n = lines.length
  if (how === 'copy') return 'Copied from'
  if (how === 'average') return n === 1 ? 'The average of this one number' : `The average of these ${n}`
  if (n === 1) return lines[0]!.sign === '-' ? 'This number with a minus in front' : 'Only this number is added up'
  const rest = lines.slice(1).map((line) => line.sign)
  if (n === 2 && lines[0]!.sign !== '-') {
    const names = lines.map((line) => ('number' in line ? line.number : line.label))
    const told = names[0] !== names[1] && names.every((name) => name.length <= LONG_NAME)
    return `${told ? names[0] : 'The first'} ${MARKS[rest[0]!][1]} ${told ? names[1] : 'the second'}`
  }
  if (rest.every((sign) => sign === '+') && lines[0]!.sign === '+') return `These ${n} added up`
  if (rest.every((sign) => sign === '*')) return `These ${n} multiplied`
  if (rest.includes('*') || rest.includes('/')) return 'Multiplied and divided, in this order'
  if (rest.every((sign) => sign === '-') && lines[0]!.sign === '+') return `The first minus the other ${n - 1}`
  const others = n === 2 ? 'second' : 'others'
  return `Start with the first, then ${rest.every((sign) => sign === '-') ? 'take away' : rest.includes('-') ? 'add or take away' : 'add'} the ${others}`
}

type Props = { steps: Steps; total: Pick<Explained, 'value' | 'now' | 'unsure' | 'trust'>; level: 'h2' | 'h3'; /** What the total is called, where nothing above says it. */ called?: string; /** The tour points here. */ aim?: boolean; onOpen: (step: Step) => void }

/** What a number is made from, one line for each part, and the total they lead to. */
export function Breakdown({ steps, total, called = 'Comes to', level: Heading, aim, onOpen }: Props) {
  const { how, lines } = steps
  /** Names that several lines have, which need the address to tell them apart. */
  const twice = useMemo(() => {
    const names = lines.flatMap((line) => ('number' in line ? [] : [line.label]))
    return new Set(names.filter((name, i) => names.indexOf(name) !== i))
  }, [lines])

  function row(line: Line, i: number) {
    const first = !i && (line.sign === '+' || line.sign === '*')
    const [mark, spoken] = MARKS[line.sign]
    const sign = (
      <span className="sign">
        {!first && (
          <>
            <span aria-hidden="true">{mark}</span>
            <span className="vh">{spoken} </span>
          </>
        )}
      </span>
    )
    if ('number' in line)
      return (
        <li key={i} className="fixed">
          {sign}
          <span className="pair">
            <span className="muted">Written in the formula</span>
            <b>{line.number}</b>
          </span>
        </li>
      )
    const { label, address, area, value, now, unsure, rough, trust, share, was, source } = line
    return (
      <li key={i}>
        <button onClick={() => onOpen(source ?? { area })}>
          {sign}
          <span className="pair">
            <span>
              {label}
              {twice.has(label) && label !== address && <small className="address"> {address}</small>}
              {trust && trust !== 'matched' && !unsure && <small>{stated(trust)}</small>}
              {rough && <small>Shown without its Excel format</small>}
            </span>
            <b>
              <Num {...{ value, now, unsure, trust }} />
            </b>
          </span>
          <Icon name="next" />
          {share !== undefined && (
            <span className="bar" aria-hidden="true">
              <i style={{ width: `${share * 100}%` }} />
              {was !== undefined && <i className="was" style={{ left: `${was * 100}%` }} />}
            </span>
          )}
        </button>
      </li>
    )
  }

  return (
    <section className="stack">
      <Fold id="made" title={headingOf(steps)} level={Heading} forced={aim}>
      <ul className={aim ? 'list parts aim' : 'list parts'}>
        {lines.map(row)}
        {how !== 'copy' && (
          <li className="total">
            <span>{called}</span>
            <b>
              <Num value={total.value} now={total.now} unsure={total.unsure} trust={total.trust} />
            </b>
          </li>
        )}
      </ul>
      {steps.rounded && <p className="small muted">These numbers are shown rounded, so they can look a little off.</p>}
      </Fold>
    </section>
  )
}
