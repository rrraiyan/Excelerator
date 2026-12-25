import { type Explained, type Groups, type Moves as Told, sheetTitle } from '../types'
import { Fold } from './Fold'
import { Icon } from './Icon'
import { Num } from './Num'
import type { Step } from './views'
import { count, UNSEEN } from './words'

/** Said where nothing can tell what a number moves. */
export const TOO_LARGE = 'This file is too large to list every number that uses this one.'

/** How many cells a group has, and how many of them show something else now. */
export const sizeOfGroup = ({ count: n, moved }: Groups['groups'][number]) => `${count(n, 'cell')}${moved ? `, ${moved === n ? 'all' : moved.toLocaleString('en')} moved` : ''}`

/** The numbers that something moves, sheet by sheet. */
export function GroupList({ told: { cells, groups }, onOpen }: { told: Groups; onOpen: (step: Step) => void }) {
  const sheets = [...new Set(groups.map((g) => g.sheet))]
  const left = cells - groups.reduce((n, g) => n + g.count, 0)
  return (
    <>
      {sheets.map((sheet) => (
        <div key={sheet} className="stack">
          <p className="small muted">On {sheetTitle(sheet)}</p>
          <ul className="list">
            {groups
              .filter((g) => g.sheet === sheet)
              .map((group) => {
                const { address, area, label, value, now, unsure, trust, rough, count: n, moved } = group
                return (
                  <li key={address} className={moved ? 'lit' : undefined}>
                    <button onClick={() => onOpen({ area })}>
                      <span className="pair">
                        <span>
                          {label}
                          {n > 1 && <small>{sizeOfGroup(group)}</small>}
                          {rough && <small>Shown without its Excel format</small>}
                        </span>
                        {n === 1 && (
                          <b>
                            <Num {...{ value, now, unsure, trust }} />
                          </b>
                        )}
                      </span>
                      <Icon name="next" />
                    </button>
                  </li>
                )
              })}
          </ul>
        </div>
      ))}
      {left > 0 && <p className="small muted">and {left.toLocaleString('en')} more</p>}
    </>
  )
}

type Props = { /** Undefined until it is known, and null where it cannot be told. */ moves: Told | null | undefined; /** A formula may use cells that its references do not show. */ unseen: boolean; mayUse?: Explained['mayUse'] | undefined; level: 'h2' | 'h3'; onOpen: (step: Step) => void }

/** Said where no formula uses a cell. `other`: a name counts too, and is most often made for one of these. */
export const NO_USE = {
  none: 'No formula uses it, so nothing else moves with it.',
  other: 'No formula uses it, but a chart, a list of choices or a colour rule may.',
  unseen: 'We see no formula that uses it, but a link may be missing here.',
}

/** Every number that uses the open one, near and far. */
export function Moves({ moves, unseen, mayUse, level: Heading, onOpen }: Props) {
  if (moves === undefined) return <p role="status" className="small muted">Following the formulas</p>
  if (!moves) return <p>{TOO_LARGE}</p>
  const { cells, groups } = moves.all
  if (!cells) return <p>{NO_USE[mayUse ?? 'none']}</p>
  const moved = groups.reduce((n, g) => n + g.moved, 0)
  return (
    <section className="stack">
      <Fold id="moves" title={`It can move ${count(cells, 'number')}`} level={Heading}>
      {moved > 0 && <p className="small">The yellow ones show something else now.</p>}
      <GroupList told={moves.all} onOpen={onOpen} />
      {unseen && <p className="small muted">{UNSEEN}</p>}
      </Fold>
    </section>
  )
}
