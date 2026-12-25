import type { Trust } from '../types'

/** Said in place of a tried number that Excel may not show. */
const UNSURE = 'Excel may show something else here'

/** What a cell shows: the value of the file and, while other numbers are tried, struck through beside the new one. */
export function Num({ value, now, unsure, trust }: { value: string; now?: string; unsure?: true; trust?: Trust }) {
  // Without a result in the file there is nothing to strike through.
  if ((now === undefined && !unsure) || trust === 'nostored') return value
  return (
    <>
      <del>
        <span className="vh">was </span>
        {value || 'empty'}
      </del>{' '}
      {unsure ? <span className="unsure">{UNSURE}</span> : now || 'empty'}
    </>
  )
}
