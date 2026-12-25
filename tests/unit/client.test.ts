import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createClient } from '../../src/client'
import type { Overview, Progress, WorkerRequest, WorkerResponse } from '../../src/types'

/** Stands in for the worker: it keeps what it is sent and answers only when a test says so. */
class FakeWorker {
  static all: FakeWorker[] = []
  sent: WorkerRequest[] = []
  ended = false
  onmessage?: (event: { data: WorkerResponse }) => void
  onerror?: () => void
  address: string
  constructor(address: string | URL) {
    this.address = String(address)
    FakeWorker.all.push(this)
  }
  postMessage(message: WorkerRequest) {
    this.sent.push(message)
  }
  terminate() {
    this.ended = true
  }
  /** Also after terminate, as an answer already on its way would. */
  progress(stage: Progress['stage'], share?: number) {
    this.onmessage?.({ data: { id: this.sent[0]!.id, progress: { stage, ...(share !== undefined && { share }) } } })
  }
  overview() {
    this.onmessage?.({ data: { id: this.sent[0]!.id, opened: { overview: {} as Overview } } })
  }
  /** Answers the last ask it was sent. */
  reply(reply: { answer: unknown } | { error: string } | { aborted: true }) {
    this.onmessage?.({ data: { id: this.sent.at(-1)!.id, ...reply } })
  }
  answer(message: string) {
    this.onmessage?.({ data: { id: this.sent[0]!.id, opened: { refusal: { code: 'damaged', message, next: '' } } } })
  }
}

const file = new Blob(['x'])
const said = (message: string) => ({ refusal: { message } })
const worker = (i: number) => FakeWorker.all[i]!

beforeEach(() => {
  FakeWorker.all = []
  vi.stubGlobal('Worker', FakeWorker)
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('asks the worker to calculate, and passes on how far it is', async () => {
  const seen: Progress[] = []
  const opened = createClient().open(file, (p) => seen.push(p))
  expect(worker(0).sent).toEqual([{ id: 1, file, calculate: true }])
  worker(0).progress('reading', 0.5)
  worker(0).progress('calculating')
  worker(0).answer('done')
  await expect(opened).resolves.toMatchObject(said('done'))
  expect(seen).toEqual([{ stage: 'reading', share: 0.5 }, { stage: 'calculating' }])
})

test('cancel rejects with AbortError and ends the worker', async () => {
  const client = createClient()
  const opened = client.open(file)
  client.cancel()
  await expect(opened).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker(0).ended).toBe(true)
})

test('a new file ends the earlier one, and a late answer from its worker is ignored', async () => {
  const client = createClient()
  const first = client.open(file)
  const firstEnds = expect(first).rejects.toMatchObject({ name: 'AbortError' })
  const second = client.open(file)
  await firstEnds
  expect(worker(0).ended).toBe(true)
  worker(0).answer('late')
  worker(1).answer('second')
  await expect(second).resolves.toMatchObject(said('second'))
})

test('the limit starts at calculating, not at reading', async () => {
  const client = createClient({ calculationLimit: 1000 })
  const opened = client.open(file)
  worker(0).progress('reading')
  // Over a slow connection, fetching what calculates can take long.
  worker(0).progress('fetching')
  vi.advanceTimersByTime(60_000)
  expect(FakeWorker.all).toHaveLength(1)
  worker(0).progress('calculating')
  vi.advanceTimersByTime(999)
  expect(FakeWorker.all).toHaveLength(1)
  vi.advanceTimersByTime(1)
  expect(FakeWorker.all).toHaveLength(2)
  worker(1).answer('stored')
  await opened
})

test('past the limit a new worker is asked for the same file without calculating', async () => {
  const opened = createClient().open(file)
  worker(0).progress('calculating')
  vi.advanceTimersByTime(20_000)
  expect(worker(0).ended).toBe(true)
  expect(worker(1).sent).toEqual([{ id: 1, file, calculate: false }])
  worker(0).answer('late')
  worker(1).progress('calculating')
  vi.advanceTimersByTime(60_000)
  expect(FakeWorker.all).toHaveLength(2)
  worker(1).answer('stored')
  await expect(opened).resolves.toMatchObject(said('stored'))
})

test('an answer in time stops the limit', async () => {
  const opened = createClient({ calculationLimit: 1000 }).open(file)
  worker(0).progress('calculating')
  worker(0).answer('done')
  await opened
  vi.advanceTimersByTime(5000)
  expect(FakeWorker.all).toHaveLength(1)
})

test('a worker that stops rejects the file', async () => {
  const opened = createClient().open(file)
  worker(0).progress('reading')
  worker(0).onerror!()
  await expect(opened).rejects.toThrow('The background worker stopped')
  expect(FakeWorker.all).toHaveLength(1)
})

test('a worker that never starts is replaced once by one loaded by its address', async () => {
  const opened = createClient().open(file)
  expect(worker(0).address).toMatch(/^blob:/)
  worker(0).onerror!()
  expect(worker(0).ended).toBe(true)
  expect(worker(1).address).not.toMatch(/^blob:/)
  expect(worker(1).sent).toEqual([{ id: 1, file, calculate: true }])
  worker(1).onerror!()
  await expect(opened).rejects.toThrow('The background worker stopped')
  expect(FakeWorker.all).toHaveLength(2)
})

test('the next file starts bound to the page again, and once that has worked nothing else is tried', async () => {
  const client = createClient()
  const first = client.open(file)
  worker(0).onerror!()
  worker(1).answer('one')
  expect(await first).toMatchObject(said('one'))
  const second = client.open(file)
  expect(worker(2).address).toMatch(/^blob:/)
  worker(2).answer('two')
  expect(await second).toMatchObject(said('two'))
  const third = client.open(file)
  worker(3).onerror!()
  await expect(third).rejects.toThrow('The background worker stopped')
  expect(FakeWorker.all).toHaveLength(4)
})

test('a worker that stops while it gets what calculates is replaced once by one that only reads', async () => {
  const opened = createClient().open(file)
  worker(0).progress('fetching')
  worker(0).onerror!()
  expect(worker(1).address).toMatch(/^blob:/)
  expect(worker(1).sent).toEqual([{ id: 1, file, calculate: false }])
  worker(1).answer('done')
  expect(await opened).toMatchObject(said('done'))
})

test('a worker that stops while calculating is replaced once by one that only reads', async () => {
  const opened = createClient().open(file)
  worker(0).progress('calculating')
  worker(0).onerror!()
  expect(worker(0).ended).toBe(true)
  expect(worker(1).sent).toEqual([{ id: 1, file, calculate: false }])
  worker(1).progress('calculating')
  worker(1).onerror!()
  await expect(opened).rejects.toThrow('The background worker stopped')
  expect(FakeWorker.all).toHaveLength(2)
})

/** A file past its limit, now with the worker that only reads. */
function restarted() {
  const client = createClient({ calculationLimit: 1000 })
  const opened = client.open(file)
  worker(0).progress('calculating')
  vi.advanceTimersByTime(1000)
  return { client, opened }
}

test('Cancel ends the worker that replaced the slow one', async () => {
  const { client, opened } = restarted()
  client.cancel()
  await expect(opened).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker(1).ended).toBe(true)
})

test('a new file ends the worker that replaced the slow one', async () => {
  const { client, opened } = restarted()
  const ends = expect(opened).rejects.toMatchObject({ name: 'AbortError' })
  const next = client.open(file)
  await ends
  expect(worker(1).ended).toBe(true)
  worker(2).answer('next')
  await expect(next).resolves.toMatchObject(said('next'))
})

test('a late error of the ended worker is ignored', async () => {
  const { opened } = restarted()
  worker(0).onerror!()
  worker(1).answer('stored')
  await expect(opened).resolves.toMatchObject(said('stored'))
  expect(FakeWorker.all).toHaveLength(2)
})

// Asks

/** A file that is open, with its worker. */
async function opened() {
  const client = createClient({ calculationLimit: 1000 })
  const answer = client.open(file)
  worker(0).progress('calculating')
  worker(0).overview()
  await answer
  return client
}

test('the worker stays after opening and answers each ask under its own id', async () => {
  const client = await opened()
  vi.advanceTimersByTime(5000)
  expect(worker(0).ended).toBe(false)
  expect(FakeWorker.all).toHaveLength(1)
  const area = { sheet: 'S', r1: 1, c1: 1, r2: 2, c2: 2 }
  const asks = [
    [() => client.rows('S', 1, 100), { type: 'rows', sheet: 'S', from: 1, to: 100 }],
    [() => client.cell({ sheet: 'S', row: 1, col: 2 }), { type: 'cell', ref: { sheet: 'S', row: 1, col: 2 } }],
    [() => client.area('S', area), { type: 'area', sheet: 'S', area }],
    [() => client.rename({ k: 'x' }), { type: 'rename', corrections: { k: 'x' } }],
    [() => client.try([{ ref: { sheet: 'S', row: 1, col: 1 }, value: 2 }]), { type: 'try', edits: [{ ref: { sheet: 'S', row: 1, col: 1 }, value: 2 }] }],
    [() => client.try([], { sheet: 'S', row: 1, col: 1 }), { type: 'try', edits: [], of: { sheet: 'S', row: 1, col: 1 } }],
    [() => client.find('rent'), { type: 'find', text: 'rent' }],
  ] as const
  for (const [ask, sent] of asks) {
    const answer = ask()
    expect(worker(0).sent.at(-1)).toMatchObject({ ask: sent })
    worker(0).reply({ answer: sent.type })
    await expect(answer).resolves.toBe(sent.type)
  }
  expect(new Set(worker(0).sent.map((s) => s.id)).size).toBe(8)
})

test('an ask fails with the worker’s reason, or as cancelled when a newer one replaced it', async () => {
  const client = await opened()
  const failed = client.rows('S', 1, 1)
  worker(0).reply({ error: 'broke' })
  await expect(failed).rejects.toThrow('broke')
  const replaced = client.rows('S', 1, 1)
  worker(0).reply({ aborted: true })
  await expect(replaced).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker(0).ended).toBe(false)
})

test('a new file ends the open one: its asks are cancelled and its late answers ignored', async () => {
  const client = await opened()
  const ask = client.rows('S', 1, 1)
  const ends = expect(ask).rejects.toMatchObject({ name: 'AbortError' })
  const next = client.open(file)
  await ends
  expect(worker(0).ended).toBe(true)
  worker(0).reply({ answer: 'late' })
  worker(0).onerror!()
  worker(1).overview()
  await expect(next).resolves.toBeDefined()
  expect(worker(1).ended).toBe(false)
})

test('whoever opened the file hears once that its worker stopped, and not when it was ended', async () => {
  const stopped = vi.fn()
  const client = createClient()
  const opening = client.open(file, undefined, stopped)
  worker(0).overview()
  await opening
  worker(0).onerror!()
  worker(0).onerror!()
  expect(stopped).toHaveBeenCalledTimes(1)
  const next = client.open(file, undefined, stopped)
  worker(1).overview()
  await next
  client.cancel()
  worker(1).onerror!()
  expect(stopped).toHaveBeenCalledTimes(1)
})

test('when the open worker dies, asks reject, now and later', async () => {
  const client = await opened()
  const ask = client.rows('S', 1, 1)
  worker(0).onerror!()
  await expect(ask).rejects.toThrow('The background worker stopped')
  await expect(client.cell({ sheet: 'S', row: 1, col: 1 })).rejects.toThrow()
  expect(FakeWorker.all).toHaveLength(1)
})

test('Cancel ends an open file too', async () => {
  const client = await opened()
  client.cancel()
  expect(worker(0).ended).toBe(true)
  await expect(client.rows('S', 1, 1)).rejects.toThrow()
})

test('a refused file, or an error while opening, ends the worker', async () => {
  const client = createClient()
  const refused = client.open(file)
  worker(0).answer('no')
  await refused
  expect(worker(0).ended).toBe(true)
  const failed = client.open(file)
  worker(1).onmessage!({ data: { id: worker(1).sent[0]!.id, error: 'bad' } })
  await expect(failed).rejects.toThrow('bad')
  expect(worker(1).ended).toBe(true)
  await expect(client.rows('S', 1, 1)).rejects.toThrow()
})
