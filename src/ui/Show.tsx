import type { Show } from '../types'
import { type Overview, sheetTitle } from '../types'

const WORDS: [Show, string][] = [
  ['typed', 'Typed in'],
  ['result', 'Worked out'],
  ['error', 'Errors'],
  ['changed', 'Changed by your try'],
  ['watched', 'Watched'],
]
export const wordOf = (show: Show) => WORDS.find(([s]) => s === show)![1]

/** Picks which cells to show. The same everywhere. */
export const ShowOnly = ({ value, onChange }: { value: Show | undefined; onChange: (show: Show | undefined) => void }) => (
  <label className="pick">
    Show{' '}
    <select value={value ?? ''} onChange={(e) => onChange((e.target.value || undefined) as Show | undefined)}>
      <option value="">Everything</option>
      {WORDS.map(([show, word]) => (
        <option key={show} value={show}>
          {word}
        </option>
      ))}
    </select>
  </label>
)

export const OnSheet = ({ sheets, value, onChange }: { sheets: Overview['sheets']; value: string | undefined; onChange: (sheet: string | undefined) => void }) => (
  <label className="pick">
    Sheet{' '}
    {/* By its place, as a name may be anything. */}
    <select value={sheets.findIndex((s) => s.name === value)} onChange={(e) => onChange(sheets[Number(e.target.value)]?.name)}>
      <option value={-1}>All sheets</option>
      {sheets.map(({ name }, i) => (
        <option key={name} value={i}>
          {sheetTitle(name)}
        </option>
      ))}
    </select>
  </label>
)
