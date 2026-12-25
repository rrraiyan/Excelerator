// What the app itself says about the café example, for the number on the first page.
import type { Ask, CellRef, Edit, Explained, GridCell, Listed, Overview, Tried, WorkerRequest, WorkerResponse } from '../../src/types'
import type { Example } from '../../src/ui/example'
import { type Area, columnLetters } from '../../src/package/refs'

/** Runs the worker's code on a file, outside a browser. */
export async function ask(file: Uint8Array<ArrayBuffer>) {
  const posted: WorkerResponse[] = []
  const self = { crypto, performance, postMessage: (response: WorkerResponse) => posted.push(response) } as { onmessage?: (event: { data: WorkerRequest }) => Promise<void> }
  Object.assign(globalThis, { self })
  await import('../../src/worker')
  let id = 0
  const send = async (request: { file: Blob; calculate: boolean } | { ask: Ask }) => {
    await self.onmessage!({ data: { id: ++id, ...request } })
    return posted.at(-1)!
  }
  const answer = async <T,>(ask: Ask) => {
    const response = await send({ ask })
    if (!('answer' in response)) throw new Error(JSON.stringify(response))
    return response.answer as T
  }
  const opened = await send({ file: new Blob([file]), calculate: true })
  if (!('opened' in opened) || !('overview' in opened.opened)) throw new Error(JSON.stringify(opened))
  return {
    overview: opened.opened.overview as Overview,
    cell: (ref: CellRef) => answer<Explained>({ type: 'cell', ref }),
    area: (sheet: string, area: Area) => answer<Listed>({ type: 'area', sheet, area }),
    rows: (sheet: string, from: number, to: number) => answer<GridCell[]>({ type: 'rows', sheet, from, to }),
    try: (edits: Edit[], of?: CellRef) => answer<Tried>({ type: 'try', edits, ...(of && { of }) }),
  }
}

/** The first result, and every cell it is made from, down to the typed numbers. */
export async function exampleOf({ overview, cell }: Awaited<ReturnType<typeof ask>>): Promise<Example> {
  const sheets = overview.sheets.map((s) => s.name)
  const idOf = (a: Area) => `${sheets.indexOf(a.sheet)}!${columnLetters(a.c1)}${a.r1}`
  const first = overview.main![0]!.ref
  const start: Area = { sheet: first.sheet, r1: first.row, c1: first.col, r2: first.row, c2: first.col }
  const cells: Example['cells'] = {}
  const waiting = [start]
  for (let area = waiting.pop(); area; area = waiting.pop()) {
    const id = idOf(area)
    if (cells[id]) continue
    const { name, value, steps, kind } = await cell({ sheet: area.sheet, row: area.r1, col: area.c1 })
    if (!steps && kind !== 'typed') throw new Error(`${id} cannot be followed`)
    const lines = steps?.lines.map((line) => {
      if ('number' in line) return [line.sign, Number(line.number)]
      waiting.push(line.area, ...(line.source ? [line.source.area] : []))
      if (line.source && line.source.via.length !== 1) throw new Error('A copy of a copy is not kept')
      const share = line.share === undefined ? null : Math.round(line.share * 1000) / 1000
      return [line.sign, idOf(line.area), ...(line.source ? [share, idOf(line.source.area)] : share !== null ? [share] : [])]
    })
    cells[id] = { name, value, ...(steps && { how: steps.how, ...(steps.rounded && { rounded: true as const }), lines }) }
  }
  return { sheets, start: idOf(start), cells }
}

export const written = (example: Example) => `${JSON.stringify(example)}\n`
