import { useEffect, useId, useRef, useState } from 'react'

/** The note is kept by the content of the file, which is another one after each saving. */
const KEPT = 'Saved on this device, for this version of the file. After the file is saved again in Excel, it starts without notes.'
/** How long typing has to stop before a note is saved. */
const PAUSE = 600

/** `about` says what the note is about, such as "this sheet". `unsaved` is set when the device did not keep what `saved` has. */
type Props = { about: string; saved: string; unsaved: boolean; onSave: (text: string) => void }

/** A note under a fold, which is open when there is one. */
export function Note({ about, saved, unsaved, onSave }: Props) {
  const id = useId()
  const [unfolded] = useState(!!saved)
  const [text, setText] = useState(saved)
  const waiting = useRef<{ text: string; timer: ReturnType<typeof setTimeout> }>(undefined)
  const save = useRef(onSave)
  save.current = onSave
  // Another tab saved this note. A box with text waiting to be saved keeps it.
  useEffect(() => {
    if (!waiting.current) setText(saved)
  }, [saved])

  function flush() {
    const typed = waiting.current
    if (!typed) return
    clearTimeout(typed.timer)
    waiting.current = undefined
    save.current(typed.text)
  }
  // Also when the page is left before the pause is over.
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  return (
    <details open={unfolded}>
      <summary>{saved ? 'Your note' : 'Add a note'}</summary>
      <label className="vh" htmlFor={id}>
        Your note about {about}
      </label>
      <textarea
        id={id}
        rows={3}
        value={text}
        onChange={(e) => {
          clearTimeout(waiting.current?.timer)
          waiting.current = { text: e.target.value, timer: setTimeout(flush, PAUSE) }
          setText(e.target.value)
        }}
        onBlur={flush}
      />
      <p role="status" className="small muted saving">
        {text === saved && (unsaved ? 'Could not be saved on this device.' : saved && KEPT)}
      </p>
    </details>
  )
}
