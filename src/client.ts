/// <reference types="vite/client" />
import workerUrl from './worker.ts?worker&url'
import type { Ask, CellRef, Edit, Explained, Found, GridCell, Input, Listed, Moves, Next, Only, Opened, Progress, Renamed, Show, Tried, WorkerRequest, WorkerResponse } from './types'
import type { Area } from './package/refs'

const WORKER = new URL(workerUrl, import.meta.url).href
/**
 * Started this way, the worker has to keep to the security policy of the page, so that nothing in it can send a file
 * anywhere. One loaded by its address goes by what the server says with it, and a host like GitHub Pages says nothing.
 */
const BOUND = URL.createObjectURL(new Blob([`import ${JSON.stringify(WORKER)}`], { type: 'text/javascript' }))

const cancelled = () => new DOMException('Cancelled', 'AbortError')

/** `calculationLimit` is in milliseconds. A workbook that takes longer is shown with the results stored in it. */
export function createClient({ calculationLimit = 20_000 } = {}) {
  let lastId = 0
  /** A worker bound to the page has worked here, so one that does not start has another cause. */
  let works = false
  /** Ends the file that is being opened, or the one that is open. */
  let end: ((reason: Error) => void) | undefined
  /** Puts an ask to the worker of the open file. */
  let send: ((ask: Ask) => Promise<unknown>) | undefined

  /** Terminates the worker, so anything still running stops and rejects. */
  function cancel() {
    end?.(cancelled())
  }

  /** A new file ends the earlier one, whose result must never appear for this one. `onStop` hears when the worker of the open file stops by itself. */
  function open(file: Blob, onProgress?: (progress: Progress) => void, onStop?: () => void) {
    cancel()
    const id = ++lastId
    return new Promise<Opened>((resolve, reject) => {
      let worker: Worker
      let limit: ReturnType<typeof setTimeout> | undefined
      /** Nothing this file's workers still say counts. */
      let over = false
      const waiting = new Map<number, { resolve: (answer: unknown) => void; reject: (reason: Error) => void }>()
      end = (reason) => {
        over = true
        clearTimeout(limit)
        worker.terminate()
        end = send = undefined
        // Does nothing once the file is open.
        reject(reason)
        for (const ask of waiting.values()) ask.reject(reason)
        waiting.clear()
      }

      function run(calculate: boolean, address = BOUND) {
        const started = new Worker(address, { type: 'module' })
        worker = started
        let spoke = false
        /** It has read the file, and has begun with what calculates. */
        let begun = false
        let open = false
        started.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
          // A terminated worker's late answer must not count.
          if (over || worker !== started) return
          spoke = true
          if (address === BOUND) works = true
          if (open) {
            const ask = waiting.get(data.id)
            if (!ask) return
            waiting.delete(data.id)
            if ('answer' in data) ask.resolve(data.answer)
            else ask.reject('error' in data ? new Error(data.error) : cancelled())
            return
          }
          if (data.id !== id) return
          if ('progress' in data) {
            onProgress?.(data.progress)
            if (data.progress.stage !== 'reading') begun = true
            // A running calculation cannot be stopped, so the worker goes and a new one only reads.
            if (calculate && data.progress.stage === 'calculating')
              limit ??= setTimeout(() => {
                started.terminate()
                run(false, address)
              }, calculationLimit)
            return
          }
          clearTimeout(limit)
          if ('error' in data) return end!(new Error(data.error))
          if (!('opened' in data)) return
          resolve(data.opened)
          if ('refusal' in data.opened) return end!(cancelled())
          open = true
          send = (ask) =>
            new Promise((resolve, reject) => {
              const own = ++lastId
              waiting.set(own, { resolve, reject })
              started.postMessage({ id: own, ask } satisfies WorkerRequest)
            })
        }
        started.onerror = () => {
          // A terminated worker's late error must not end the next file.
          if (over || worker !== started) return
          // A browser that does not take a worker of this kind.
          if (!spoke && address === BOUND && !works) {
            started.terminate()
            return run(calculate, WORKER)
          }
          // Most likely the calculation ran out of memory, so it is treated like one that takes too long.
          if (!open && calculate && begun) {
            clearTimeout(limit)
            started.terminate()
            run(false, address)
          } else {
            end!(new Error('The background worker stopped'))
            if (open) onStop?.()
          }
        }
        started.postMessage({ id, file, calculate } satisfies WorkerRequest)
      }
      run(true)
    })
  }

  /** Rejects when no file is open. */
  const ask = <T>(question: Ask) => (send ? (send(question) as Promise<T>) : Promise.reject<T>(new Error('The background worker stopped')))

  return {
    open,
    cancel,
    rows: (sheet: string, from: number, to: number) => ask<GridCell[]>({ type: 'rows', sheet, from, to }),
    cell: (ref: CellRef, map?: true) => ask<Explained>({ type: 'cell', ref, ...(map && { map }) }),
    area: (sheet: string, area: Area, map?: true) => ask<Listed>({ type: 'area', sheet, area, ...(map && { map }) }),
    rename: (corrections: Record<string, string>) => ask<Renamed>({ type: 'rename', corrections }),
    try: (edits: Edit[], of?: CellRef, watch?: CellRef[]) => ask<Tried>({ type: 'try', edits, ...(of && { of }), ...(watch && { watch }) }),
    moves: (ref: CellRef, near?: true) => ask<Moves | null>({ type: 'moves', ref, ...(near && { near }) }),
    inputs: () => ask<Input[]>({ type: 'inputs' }),
    find: (text: string, only?: Only) => ask<Found>({ type: 'find', text, ...(only && { only }) }),
    next: (sheet: string, show: Show, from: { row: number; col: number }, back?: true) => ask<Next>({ type: 'next', sheet, show, from, ...(back && { back }) }),
  }
}
