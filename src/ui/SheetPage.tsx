import type { CSSProperties, ReactNode } from 'react'
import { type Overview, sheetTitle } from '../types'
import { Fold } from './Fold'
import { Lists } from './Lists'
import { holds, neighbours, type Sheet } from './words'

/** More linked sheets than this are shown when asked. */
const LINKED = 8

type Props = {
  overview: Overview
  sheet: Sheet
  /** The lists of sheets shown whole. */
  all: string[]
  onAll: (list: string) => void
  onSheet: (sheet: string) => void
  /** What the marks in the grid mean, for those that are in it. */
  marks: { picked: boolean; used: boolean; odd: boolean }
  /** Room that the grid leaves, where that is not the usual. */
  height: string | undefined
  /** The note about the sheet. */
  note: ReactNode
  /** The grid. */
  children: ReactNode
}

/** `unsure`: a link can be missing. */
function about(kind: Sheet['kind'], used: boolean, unsure: boolean) {
  if (kind === 'result') return used ? 'Holds results.' : `Holds results. ${unsure ? 'We see no sheet that uses them.' : 'No other sheet uses them.'}`
  return { working: 'Works things out from other sheets.', input: 'Other sheets use it.', alone: unsure ? 'We see no link to another sheet.' : 'Not linked to any other sheet.' }[kind]
}

/** One sheet: what it does, its cells, and what is secondary under folds. */
export function SheetPage({ overview, sheet, all, onAll, onSheet, marks, height, note, children }: Props) {
  const { uses, usedBy } = neighbours(overview, sheet.name)
  const lists = overview.lists.filter((l) => l.sheet === sheet.name)

  const links = (title: string, names: string[]) =>
    names.length > 0 && (
      <div className="links" role="group" aria-label={title}>
        <span>{title}</span>
        {names.slice(0, all.includes(title) || names.length <= LINKED + 1 ? undefined : LINKED).map((name) => (
          <button key={name} className="chip" onClick={() => onSheet(name)}>
            {sheetTitle(name)}
          </button>
        ))}
        {!all.includes(title) && names.length > LINKED + 1 && (
          <button className="quiet" onClick={() => onAll(title)}>
            Show all {names.length}
          </button>
        )}
      </div>
    )

  return (
    <main className="sheet wide" style={{ '--taken': height } as CSSProperties}>
      <div className="title">
        <h1 tabIndex={-1}>{sheetTitle(sheet.name)}</h1>
        <p>
          {overview.sheets.length > 1 ? about(sheet.kind, usedBy.length > 0, overview.unseen || sheet.named) : 'The only sheet in this file.'} {holds(sheet)}.
        </p>
        {sheet.hidden && <p>This sheet is hidden in Excel.</p>}
        {sheet.title !== null && <p className="muted">Its own title: {sheet.title}</p>}
      </div>
      <div className="stack">
        {children}
        <p className="key small muted">
          <span id="mark-typed" className={sheet.typed ? undefined : 'vh'}>
            <i className="typed" />
            Typed
          </span>
          {sheet.formulas > 0 && (
            <span>
              <i />
              Worked out
            </span>
          )}
          {marks.odd && (
            <span id="mark-odd">
              <i className="odd" />
              Worth checking
            </span>
          )}
          {marks.picked && (
            <span id="mark-picked">
              <i className="picked" />
              The number you picked
            </span>
          )}
          {marks.used && (
            <span id="mark-used">
              <i className="used" />
              Used by the number you picked
            </span>
          )}
          <span>Press any number to see where it comes from.</span>
        </p>
      </div>
      <div>
        {uses.length + usedBy.length > 0 && (
          <Fold id="linked" title="Sheets it is linked to">
            {links('Uses', uses)}
            {links('Used by', usedBy)}
          </Fold>
        )}
        {lists.length > 0 && (
          <Fold id="lists" title="What the lists hold" shut>
            <Lists lists={lists} big={overview.main === null} />
          </Fold>
        )}
        {note}
      </div>
    </main>
  )
}
