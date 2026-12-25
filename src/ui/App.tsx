/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react'
import { createClient } from '../client'
import { deleteAll, isPending, keepSaved, type Pending, readSaved, type Saved, storageKey, withPending } from '../store'
import { CHANGED, key as cellKey, type Input, type Overview, type Progress } from '../types'
import { Demo } from './Demo'
import { Forget } from './Forget'
import { Icon } from './Icon'
import { useMedia } from './media'
import { Open } from './Open'
import { useViews } from './views'
import { type Plan, planTour } from './way'
import { mostLinked } from './words'
import { Workspace } from './Workspace'
import './styles/base.css'
import './styles/lists.css'
import './styles/frame.css'
import './styles/pages.css'
import './styles/sheet.css'
import './styles/number.css'
import './styles/map.css'

const client = createClient()
const START = { at: 'start' } as const
/** The café example, which comes with the app. */
const EXAMPLE = { address: `${import.meta.env.BASE_URL}cafe.xlsx`, name: 'Riverside Café plan 2027.xlsx' }
/** A link with this opens the example at once. A site where it is shared can add more. */
const EXAMPLE_LINK = '?example'
const wantsExample = () => new URLSearchParams(location.search).has('example')
const STOPPED = 'Something went wrong, so this file has to be opened again. Your file is not changed.'
const NOTHING: Saved = { notes: {}, names: {}, looked: {}, watched: {} }

type State =
  | { at: 'start' }
  | { at: 'opening'; name: string; progress: Progress }
  /** `again` is the file that has to be opened again. */
  | { at: 'refused'; message: string; next?: string; again?: { file: File; example: boolean } }
  | { at: 'open'; name: string; overview: Overview; plan: Plan; inputs: Input[]; example: boolean }

/** The file opens without them. When it was ended, that counts. */
const noneUnlessEnded = (error: Error): Input[] => {
  if (error.name === 'AbortError') throw error
  return []
}
const reading = (name: string): State => ({ at: 'opening', name, progress: { stage: 'reading' } })

export function App() {
  const [state, setState] = useState<State>(() => (wantsExample() ? reading(EXAMPLE.name) : START))
  /** Raised when names change, so that what shows a name asks again. */
  const [version, setVersion] = useState(0)
  const [, setWritten] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const saved = useRef(NOTHING)
  /** What the device has not kept of this file. */
  const pending = useRef<Pending>(new Map())
  const fingerprint = useRef<string>(undefined)
  /** The open number takes the place of the page. The same width is in styles/frame.css. */
  const narrow = useMedia('(max-width: 1180px)')
  /** The tour was refused, stopped or finished, and is not offered again until the app is opened anew. */
  const [toured, setToured] = useState(false)
  const views = useViews(narrow)
  const { entry } = views

  // What had the focus is gone, so it goes to the heading. Not when the page is first shown.
  useEffect(() => {
    if (state !== START) heading.current?.focus()
  }, [state.at])

  /** Keeps a note, a name or a tick. False when the device did not keep it; the page still has it. */
  function keep(file: string, kind: keyof Saved, id: string, text: string) {
    const written = keepSaved(file, pending.current, kind, id, text)
    saved.current = written.saved
    setWritten((n) => n + 1)
    return written.ok
  }

  /** Has every name worked out again. */
  async function applyNames() {
    try {
      const renamed = await client.rename(saved.current.names)
      setState((now) => (now.at === 'open' ? { ...now, overview: { ...now.overview, ...renamed } } : now))
      setVersion((n) => n + 1)
    } catch {
      // Another file has taken this one's place, or the worker is gone and the views say so.
    }
  }

  /** Counts what is opened, so that an example that arrives late gives way. */
  const turn = useRef(0)
  async function openExample() {
    const own = ++turn.current
    const { address, name } = EXAMPLE
    setState(reading(name))
    let file: File
    try {
      const response = await fetch(address)
      if (!response.ok) throw new Error('The example is not there')
      file = new File([await response.blob()], name)
    } catch {
      if (own === turn.current) setState({ at: 'refused', message: 'The example could not be opened.', next: 'You can still open a file of your own.' })
      return
    }
    if (own === turn.current) await open(file, { example: true })
  }
  useEffect(() => {
    if (wantsExample()) void openExample()
  }, [])

  async function open(file: File, { again = false, example = false } = {}) {
    turn.current++
    let stopped = false
    /** All that came from the worker goes with it, and so does every number that was tried. */
    const stop = () => {
      stopped = true
      setState({ at: 'refused', message: STOPPED, again: { file, example } })
    }
    const { name } = file
    const link = example ? EXAMPLE_LINK : location.pathname
    fingerprint.current = undefined
    views.reset()
    setState(reading(name))
    // Loading the page again gives the example only while it is open.
    history.replaceState(history.state, '', link)
    try {
      const opened = await client.open(file, (progress) => setState({ at: 'opening', name, progress }), stop)
      if ('refusal' in opened) return setState({ at: 'refused', ...opened.refusal })
      let { overview } = opened
      pending.current.clear()
      saved.current = readSaved(overview.fingerprint)
      if (Object.keys(saved.current.names).length) overview = { ...overview, ...(await client.rename(saved.current.names)) }
      const plan = await planTour(client, overview)
      const inputs = overview.main?.length && !overview.untried ? (await client.inputs().catch(noneUnlessEnded)).filter((input) => input.toResult) : []
      if (stopped) return
      fingerprint.current = overview.fingerprint
      setState({ at: 'open', name, overview, plan, inputs, example })
      views.reset({ sheet: mostLinked(overview), link })
    } catch (error) {
      // A newer file or Cancel ended this one.
      if (stopped || (error as Error).name === 'AbortError') return
      // A browser can refuse a file that was chosen before it was saved again.
      const own = turn.current
      const changed = (error as Error).message === CHANGED || (again && (await file.slice(0, 1).arrayBuffer().then(() => false, () => true)))
      if (own !== turn.current) return
      if (changed) setState({ at: 'refused', message: CHANGED })
      else
        setState({ at: 'refused', message: `Could not read this file: ${(error as Error).message}`, next: 'Load this page again and try once more. If it keeps happening, close other tabs and programs first, because large files need memory.' })
    }
  }

  // Another tab may save something about the same file.
  useEffect(() => {
    const stored = ({ key }: StorageEvent) => {
      const file = fingerprint.current
      if (!file || (key !== null && key !== storageKey(file))) return
      const names = JSON.stringify(saved.current.names)
      saved.current = withPending(file, pending.current)
      setWritten((n) => n + 1)
      if (JSON.stringify(saved.current.names) !== names) void applyNames()
    }
    window.addEventListener('storage', stored)
    return () => window.removeEventListener('storage', stored)
  }, [])

  // A file dropped anywhere opens here. Without this the browser would leave the page to show it.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const drop = (e: DragEvent) => {
      const file = e.dataTransfer?.files[0]
      if (!file) return
      e.preventDefault()
      void open(file)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

  function cancel() {
    turn.current++
    client.cancel()
    history.replaceState(history.state, '', location.pathname)
    setState({ at: 'start' })
  }

  function forget() {
    if (!deleteAll()) return false
    pending.current.clear()
    saved.current = NOTHING
    if (state.at === 'open') void applyNames()
    setWritten((n) => n + 1)
    return true
  }

  const choosing = state.at === 'start' || state.at === 'refused'
  const opened = state.at === 'open'
  return (
    <>
      {/* Always the same element, for its live region and for the file input that "Open another file" uses. */}
      <div role={opened ? undefined : 'main'} className={opened ? undefined : 'start'}>
        <div className={opened ? undefined : 'left'}>
          {!opened && (
            <>
              <div className="brand">
                <i />
                Excelerator
              </div>
              <div className="stack">
                <h1 ref={heading} tabIndex={-1}>
                  Understand any Excel file
                </h1>
                {state.at === 'start' && <p className="lead">Open a workbook someone else built. See where every number comes from, and what to question before you rely on it.</p>}
              </div>
            </>
          )}
          {/* Always here, so that screen readers hear what changes in it. */}
          <div role="status" className={opened ? 'vh' : 'stack'}>
            {state.at === 'opening' && (
              <>
                <p className="lead">{state.name}</p>
                <p>{{ reading: 'Reading the file', fetching: 'Getting the calculator ready. This takes longest the first time.', calculating: 'Checking the results' }[state.progress.stage]}</p>
                {state.progress.stage === 'reading' && <progress aria-label="Reading the file" value={state.progress.share ?? 0} />}
                {state.progress.stage === 'fetching' && <progress aria-label="Getting the calculator ready" />}
              </>
            )}
            {state.at === 'refused' && (
              <div className="note">
                <Icon name="alert" />
                <div>
                  <p>
                    <strong>{state.message}</strong>
                  </p>
                  <p>{state.next}</p>
                </div>
              </div>
            )}
            {opened && `Opened ${state.name}`}
          </div>
          {state.at === 'opening' && <button onClick={cancel}>Cancel</button>}
          {state.at === 'refused' && state.again && <button onClick={() => open(state.again!.file, { again: true, example: state.again!.example })}>Open it again</button>}
          <Open ref={input} shown={choosing} onFile={(file) => open(file)} />
          {choosing && (
            <div className="row">
              <span>No file at hand?</span>
              <button onClick={openExample}>Open the café example</button>
            </div>
          )}
          {state.at === 'start' && <Forget onDelete={forget} />}
          {state.at === 'start' && (
            <p className="about small">
              <a href="https://github.com/rrraiyan/Excelerator">The code on GitHub</a>
              <a href={`${import.meta.env.BASE_URL}licenses.txt`}>Licences of the parts it uses</a>
            </p>
          )}
        </div>
        {!opened && <Demo />}
      </div>
      {opened && entry && (
        <Workspace
          key={state.overview.fingerprint}
          name={state.name}
          overview={state.overview}
          plan={state.plan}
          inputs={state.inputs}
          example={state.example}
          toured={toured}
          onToured={() => setToured(true)}
          entry={entry}
          views={views}
          narrow={narrow}
          version={version}
          saved={saved.current}
          isUnsaved={(id) => isPending(pending.current, 'notes', id)}
          client={client}
          onKeep={(kind, id, text) => keep(state.overview.fingerprint, kind, id, text)}
          onRename={async (ref, text) => {
            const ok = keep(state.overview.fingerprint, 'names', cellKey(ref), text)
            await applyNames()
            return ok
          }}
          onMain={(main) =>
            setState((now) => {
              if (now.at !== 'open') return now
              const own = now.overview.main?.map(({ now: _, unsure: __, ...result }) => result) ?? null
              return { ...now, overview: { ...now.overview, main: main === undefined ? own : main } }
            })
          }
          onForget={forget}
          onOtherFile={() => input.current?.click()}
        />
      )}
    </>
  )
}
