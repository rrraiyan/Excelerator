import { useEffect, useRef, useState } from 'react'
import { anySaved } from '../store'

/** Deletes what this browser keeps. Shown only when there is something. */
export function Forget({ onDelete }: { onDelete: () => boolean }) {
  const [asking, setAsking] = useState(false)
  const [outcome, setOutcome] = useState('')
  const status = useRef<HTMLParagraphElement>(null)
  /** The question was closed with "Keep", so the focus goes back to what asked it. */
  const kept = useRef(false)
  // The button that had the focus is gone, so it goes to what happened.
  useEffect(() => {
    if (outcome) status.current?.focus()
  }, [outcome])
  const some = anySaved()
  if (!some && !outcome) return null
  return (
    <details>
      <summary>What is kept on this device</summary>
      {some && (
        <>
          <p className="small muted">Your notes, the names you corrected and what you ticked off are kept in this browser, with the sheet and cell they belong to. They are for the version of the file you had open. After a file is saved again in Excel, it starts without them. Nothing else from your files is kept.</p>
          {asking ? (
            <div className="row">
              <p>Delete all notes, corrected names and ticks, for every workbook?</p>
              <button
                onClick={() => {
                  setAsking(false)
                  setOutcome(onDelete() ? 'Deleted.' : 'Could not be deleted.')
                }}
              >
                Delete
              </button>
              <button
                autoFocus
                onClick={() => {
                  kept.current = true
                  setAsking(false)
                }}
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              ref={(button) => {
                if (!button || !kept.current) return
                kept.current = false
                button.focus()
              }}
              onClick={() => {
                setAsking(true)
                setOutcome('')
              }}
            >
              Delete everything saved on this device
            </button>
          )}
        </>
      )}
      <p role="status" tabIndex={-1} ref={status}>
        {outcome}
      </p>
    </details>
  )
}
