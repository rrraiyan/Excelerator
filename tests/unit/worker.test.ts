import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { type Ask, type Edit, FAILED_REASON, type Explained, type Found, type GridCell, type Input, key, type Listed, type Moves, type Next, type Only, type Overview, type Renamed, type Show, type Tried, type WorkerRequest, type WorkerResponse } from '../../src/types'
import { type FixtureCell, type FixtureSheet, MAIN, makeXlsx, rel, rels } from '../fixtures/make'

const file = new Blob([makeXlsx([{ name: 'S', cells: { A1: { value: 'Answer' }, B1: { formula: '21*2', value: 43 } } }])])
const broken = () => {
  throw new Error('the engine broke')
}

beforeEach(() => vi.resetModules())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../../src/engine/engine')
  vi.doUnmock('../../src/engine/trust')
  vi.doUnmock('../../src/engine/tried')
  vi.doUnmock('../../src/package/read')
  vi.restoreAllMocks()
})

/** Runs the worker's code on a file. `send` posts an ask and gives what comes back for it. */
async function start(given: Blob = file) {
  const posted: WorkerResponse[] = []
  // The engine takes its random numbers from `self` in a worker.
  const self = { crypto, performance, postMessage: (response: WorkerResponse) => posted.push(response) } as { crypto: Crypto; performance: Performance; postMessage: (response: WorkerResponse) => void; onmessage?: (event: { data: WorkerRequest }) => Promise<void> }
  vi.stubGlobal('self', self)
  await import('../../src/worker')
  await self.onmessage!({ data: { id: 1, file: given, calculate: true } })
  const last = posted.at(-1)!
  if (!('opened' in last) || !('overview' in last.opened)) throw new Error(JSON.stringify(last))
  let id = 1
  const send = async (ask: Ask) => {
    const own = ++id
    await self.onmessage!({ data: { id: own, ask } })
    return posted.find((r) => r.id === own && !('progress' in r))!
  }
  const answer = async <T,>(ask: Ask) => {
    const response = await send(ask)
    if (!('answer' in response)) throw new Error(JSON.stringify(response))
    return response.answer as T
  }
  return {
    overview: last.opened.overview,
    send,
    rows: (sheet: string, from: number, to: number) => answer<GridCell[]>({ type: 'rows', sheet, from, to }),
    cell: (sheet: string, row: number, col: number) => answer<Explained>({ type: 'cell', ref: { sheet, row, col } }),
    area: (sheet: string, r1: number, c1: number, r2: number, c2: number) => answer<Listed>({ type: 'area', sheet, area: { sheet, r1, c1, r2, c2 } }),
    rename: (corrections: Record<string, string>) => answer<Renamed>({ type: 'rename', corrections }),
    find: (text: string, only?: Only) => answer<Found>({ type: 'find', text, ...(only && { only }) }),
    next: (sheet: string, show: Show, row = 1, col = 0, back?: true) => answer<Next>({ type: 'next', sheet, show, from: { row, col }, ...(back && { back }) }),
    near: (ref: Edit['ref']) => answer<Moves | null>({ type: 'moves', ref, near: true }),
    try: (edits: Edit[], of?: Edit['ref'], watch?: Edit['ref'][]) => answer<Tried>({ type: 'try', edits, ...(of && { of }), ...(watch && { watch }) }),
    moves: (ref: Edit['ref']) => answer<Moves | null>({ type: 'moves', ref }),
    inputs: () => answer<Input[]>({ type: 'inputs' }),
    /** Opens another file in the same worker. */
    open: async (next: Blob) => {
      await self.onmessage!({ data: { id: ++id, file: next, calculate: true } })
    },
  }
}
const overview = async (): Promise<Overview> => (await start()).overview

const stored = { level: 'look-only', reason: FAILED_REASON, results: { unchecked: 1 }, main: [{ name: 'Answer', value: '43', trust: 'unchecked' }] }

test('an engine that throws while opening leaves the stored results and the reason', async () => {
  vi.doMock('../../src/engine/engine', () => ({ openEngine: async () => broken(), knowsFunction: () => true }))
  expect(await overview()).toMatchObject(stored)
})

test('an engine that throws while comparing leaves the stored results and the reason', async () => {
  let closed = false
  vi.doMock('../../src/engine/engine', () => ({ openEngine: async () => ({ level: 'full', calculated: true, close: () => void (closed = true) }) }))
  vi.doMock('../../src/engine/trust', () => ({ assignTrust: broken }))
  expect(await overview()).toMatchObject(stored)
  expect(closed).toBe(true)
})

// Asks

const made = (sheets: FixtureSheet[]) => new Blob([makeXlsx(sheets)])
const budget = () =>
  made([
    { name: 'In', cells: { A1: { value: 'Item' }, B1: { value: 'Cost' }, A2: { value: 'Rent' }, B2: { value: 1200 }, A3: { value: 'Food' }, B3: { value: 300 }, C3: { value: true }, D3: { value: '' } } },
    {
      name: 'Out',
      cells: {
        A1: { value: 'Total' }, B1: { formula: 'SUM(In!B2:B3)', value: 1500 },
        A2: { value: 'Twice' }, B2: { formula: 'B1*2', value: 3000 },
        A3: { value: 'Wrong' }, B3: { formula: 'B1+1', value: 7 },
        A4: { value: 'Unsaved' }, B4: { formula: 'B1' },
        A5: { value: 'Dice' }, B5: { formula: 'RAND()', value: 0.5 },
      },
    },
  ])

test('the overview says what the views need', async () => {
  const { overview } = await start(budget())
  expect(overview.fingerprint).toMatch(/^[0-9a-f]{64}$/)
  expect(overview.tour).toEqual(['Out', 'In'])
  expect(overview.sheets.map((s) => [s.name, s.rows, s.cols])).toEqual([['In', 3, 4], ['Out', 5, 2]])
  expect(overview.main![0]!.ref).toEqual({ sheet: 'Out', row: 2, col: 2 })
  // What a result is made from comes with the cell, when it is opened.
  expect(Object.keys(overview.main![0]!).sort()).toEqual(['found', 'name', 'ref', 'trust', 'value'])
})

test('rows gives the filled cells with their text, kind and state', async () => {
  const { rows } = await start(budget())
  expect(await rows('In', 2, 3)).toEqual([
    { row: 2, col: 1, text: 'Rent', kind: 'text' },
    { row: 2, col: 2, text: '1200', kind: 'typed', number: true },
    { row: 3, col: 1, text: 'Food', kind: 'text' },
    { row: 3, col: 2, text: '300', kind: 'typed', number: true },
    // True is typed in, but is no number.
    { row: 3, col: 3, text: 'TRUE', kind: 'typed' },
  ])
  const out = await rows('Out', 1, 1000)
  expect(out.filter((c) => c.col === 2).map((c) => [c.text, c.kind, c.trust])).toEqual([
    ['1500', 'result', 'matched'],
    ['3000', 'result', 'matched'],
    ['7', 'result', 'mismatch'],
    ['no result stored', 'result', 'nostored'],
    ['0.5', 'result', 'random'],
  ])
})

test('rows gives at most 1,000 rows', async () => {
  const cells = Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [`A${i + 1}`, { value: i }]))
  const { rows } = await start(made([{ name: 'S', cells }]))
  expect((await rows('S', 1, 1100)).map((c) => c.row).at(-1)).toBe(1000)
})

test('cell gives all that the explanation shows', async () => {
  const { cell } = await start(budget())
  expect(await cell('Out', 1, 2)).toEqual({
    name: 'Total',
    from: 'nearby',
    value: '1500',
    kind: 'result',
    number: true,
    trust: 'matched',
    sentence: 'Adds up 2 cells: Rent to Food on sheet In.',
    formula: 'SUM(In!B2:B3)',
    parts: [{ label: 'Rent to Food', address: 'In!B2:B3', area: { sheet: 'In', r1: 2, c1: 2, r2: 3, c2: 2 }, value: '' }],
    steps: {
      how: 'added',
      lines: [
        { sign: '+', label: 'Rent', address: 'In!B2', area: { sheet: 'In', r1: 2, c1: 2, r2: 2, c2: 2 }, value: '1200', kind: 'typed', share: 1 },
        { sign: '+', label: 'Food', address: 'In!B3', area: { sheet: 'In', r1: 3, c1: 2, r2: 3, c2: 2 }, value: '300', kind: 'typed', share: 0.25 },
      ],
    },
  })
  expect(await cell('In', 2, 2)).toMatchObject({ name: 'Rent', kind: 'typed', number: true, value: '1200', sentence: null, parts: [] })
  expect(await cell('In', 9, 9)).toMatchObject({ name: 'I9', from: 'none', kind: 'empty', value: '', parts: [] })
  expect(await cell('In', 3, 4)).toMatchObject({ kind: 'empty' })
  expect(await cell('Out', 4, 2)).toMatchObject({ kind: 'result', value: 'no result stored', trust: 'nostored' })
})

test('area gives the first 50 filled cells of a block and how many there are', async () => {
  const cells: Record<string, FixtureCell> = { A1: { value: 'Amount' } }
  for (let i = 2; i <= 81; i++) cells[`A${i}`] = { value: i }
  const { area } = await start(made([{ name: 'S', cells }]))
  const found = await area('S', 1, 1, 1048576, 1)
  expect(found.total).toBe(81)
  expect(found.cells).toHaveLength(50)
  expect(found.partly).toBeUndefined()
  expect(found.cells[1]).toEqual({ label: 'Amount', address: 'A2', area: { sheet: 'S', r1: 2, c1: 1, r2: 2, c2: 1 }, value: '2', kind: 'typed' })
})

test('a corrected name is used everywhere that cell is named', async () => {
  const cells: Record<string, FixtureCell> = { A1: { value: 'Rent' }, B1: { value: 5 }, A2: { value: 'Sum' }, B2: { formula: 'B1*2', value: 10 } }
  for (let i = 3; i <= 12; i++) cells[`D${i}`] = { formula: `E${i}*2`, value: 2 }
  cells.C8 = { value: 'Extra' }
  cells.D8 = { value: 9 }
  const { rename, cell, area } = await start(made([{ name: 'S', cells }]))
  const names = { [key({ sheet: 'S', row: 1, col: 2 })]: 'Monthly rent', [key({ sheet: 'S', row: 2, col: 2 })]: 'Both', [key({ sheet: 'S', row: 8, col: 4 })]: 'Odd one' }
  const renamed = await rename(names)
  expect(renamed.main![0]).toMatchObject({ name: 'Both', found: false })
  expect(renamed.things.map((t) => t.title).join()).toContain('Odd one on sheet S is a typed number')
  expect(await cell('S', 2, 2)).toMatchObject({ name: 'Both', from: 'yours', sentence: 'Works out Monthly rent times 2.' })
  expect((await area('S', 1, 1, 1, 2)).cells[1]).toMatchObject({ label: 'Monthly rent' })
  expect((await rename({})).main![0]).toMatchObject({ name: 'Sum', found: true })
  expect(await cell('S', 1, 2)).toMatchObject({ name: 'Rent', from: 'nearby' })
})

// Big books

/** A workbook the reader treats as too big to keep, without being large. */
function makeBig() {
  vi.doMock('../../src/package/read', async (original) => {
    const read = await original<typeof import('../../src/package/read')>()
    return { ...read, readBook: (given: Blob) => read.readBook(given, { maxCells: 5 }), readRows: vi.fn(read.readRows) }
  })
}

/** 2,500 rows of a name and a number. F1 uses a number far down, and F2 one near the top. */
function people() {
  const cells: Record<string, FixtureCell> = { A1: { value: 'Name' }, B1: { value: 'Paid' }, C1: { value: 'Amount' }, F2: { formula: 'B2000*2', value: 2 }, F3: { formula: 'B3+1', value: 4 }, F4: { formula: 'SUM(B2:B2000)', value: 1 } }
  for (let row = 2; row <= 2500; row++) Object.assign(cells, { [`A${row}`]: { value: `Person ${row}` }, [`B${row}`]: { value: row }, [`C${row}`]: { value: row } })
  return made([{ name: 'People', cells }])
}
const reads = async () => vi.mocked((await import('../../src/package/read')).readRows).mock.calls

test('a big book reads later rows again, in blocks of 1,000, and keeps them', async () => {
  makeBig()
  const { rows, overview } = await start(people())
  expect(overview.level).toBe('big')
  expect((await rows('People', 1901, 2100)).map((c) => c.row).filter((r, i, all) => all.indexOf(r) === i)).toHaveLength(200)
  expect((await rows('People', 1001, 1100))[0]).toMatchObject({ row: 1001, col: 1, text: 'Person 1001' })
  expect((await reads()).map((c) => [c[3], c[4]])).toEqual([[1001, 2000], [2001, 3000]])
  expect(await rows('People', 1, 1)).toHaveLength(3)
})

test('a big book keeps the last 8 blocks', async () => {
  makeBig()
  const { rows } = await start(people())
  for (let k = 0; k < 9; k++) await rows('People', k * 1000 + 1, k * 1000 + 1)
  await rows('People', 1001, 1001)
  expect(await reads()).toHaveLength(9)
  await rows('People', 1, 1)
  expect(await reads()).toHaveLength(10)
})

test('a new ask for rows ends the read nobody waits for any more', async () => {
  makeBig()
  const { send } = await start(people())
  const [first, second] = await Promise.all([send({ type: 'rows', sheet: 'People', from: 1001, to: 1001 }), send({ type: 'rows', sheet: 'People', from: 2001, to: 2001 })])
  expect(first).toMatchObject({ aborted: true })
  expect(second).toHaveProperty('answer')
  // A cell still waits for this one.
  const [cell, rows] = await Promise.all([send({ type: 'cell', ref: { sheet: 'People', row: 1002, col: 1 } }), send({ type: 'rows', sheet: 'People', from: 1, to: 1 })])
  expect(cell).toMatchObject({ answer: { value: 'Person 1002' } })
  expect(rows).toHaveProperty('answer')
})

test('in a big book, a used cell that was not read is its address, and is never called empty', async () => {
  makeBig()
  const { cell, area } = await start(people())
  expect(await cell('People', 2, 6)).toMatchObject({
    sentence: 'Works out B2000 times 2.',
    parts: [{ label: 'B2000', value: 'open it to see its value', kind: 'unread' }],
  })
  expect(await cell('People', 3, 6)).toMatchObject({ parts: [{ label: 'Person 3, Paid', value: '3' }] })
  expect((await cell('People', 4, 6)).parts[0]!.label).toBe('Person 2, Paid to B2000')
  expect(await cell('People', 2000, 2)).toMatchObject({ name: 'Person 2000, Paid', value: '2000', kind: 'typed' })
  const block = await area('People', 990, 2, 2000, 2)
  expect(block).toMatchObject({ total: 11, partly: true })
  expect((await area('People', 2, 2, 60, 2))).toMatchObject({ total: 59 })
  expect((await area('People', 2, 2, 60, 2)).partly).toBeUndefined()
})

test('a cell filled from elsewhere says where from, and a formula is shown as Excel writes it', async () => {
  const xml =
    '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="C1"><f t="array" ref="C1:C2">A1:A2*2</f><v>2</v></c><c r="D1"><f>_xlfn.SINGLE(A1)</f><v>1</v></c></row>' +
    '<row r="2"><c r="A2"><v>2</v></c><c r="B2"><f t="dataTable" ref="B2:B3" dt2D="0" dtr="0" r1="A1"/><v>1</v></c><c r="C2"><v>4</v></c></row><row r="3"><c r="B3"><v>2</v></c></row></sheetData>'
  const { cell } = await start(made([{ name: 'S', xml }]))
  expect((await cell('S', 2, 3)).filled).toEqual({ table: false, address: 'C1', area: { sheet: 'S', r1: 1, c1: 3, r2: 1, c2: 3 } })
  expect((await cell('S', 3, 2)).filled).toEqual({ table: true, address: 'B2:B3', area: { sheet: 'S', r1: 2, c1: 2, r2: 3, c2: 2 } })
  expect((await cell('S', 2, 2)).filled).toMatchObject({ table: true })
  // The first cell of an array formula holds the formula itself.
  expect((await cell('S', 1, 3)).filled).toBeUndefined()
  expect((await cell('S', 1, 4)).formula).toBe('@A1')
})

test('each sheet says whether a value on it is not shown as in Excel', async () => {
  const styles = { rels: rel('rId20', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="3"/><xf numFmtId="12"/></cellXfs></styleSheet>` } }
  const { overview } = await start(new Blob([makeXlsx([{ name: 'Plain', cells: { A1: { value: 1000, style: 1 } } }, { name: 'Odd', cells: { A1: { value: 5, style: 1 }, A2: { value: 0.5, style: 2 } } }], styles)]))
  expect(overview.sheets.map((s) => s.rough)).toEqual([false, true])
})

test('in a big book, a used result in the formula’s own row is not checked', async () => {
  makeBig()
  const cells: Record<string, FixtureCell> = {}
  for (let row = 1; row <= 80; row++) Object.assign(cells, { [`A${row}`]: { value: row }, [`B${row}`]: { formula: `A${row}*2`, value: row * 2 }, [`C${row}`]: { formula: `B${row}+1`, value: row * 2 + 1 } })
  const { cell } = await start(made([{ name: 'S', cells }]))
  expect((await cell('S', 70, 3)).parts[0]).toMatchObject({ value: '140', trust: 'unchecked' })
})

test('in a big book, a new explanation ends the read only an earlier one waited for', async () => {
  makeBig()
  const { send } = await start(people())
  const ask = (row: number) => send({ type: 'cell', ref: { sheet: 'People', row, col: 1 } })
  const [first, second] = await Promise.all([ask(1002), ask(2002)])
  expect(first).toMatchObject({ aborted: true })
  expect(second).toMatchObject({ answer: { value: 'Person 2002' } })
  // What the grid still waits for goes on.
  const [rows, third] = await Promise.all([send({ type: 'rows', sheet: 'People', from: 1001, to: 1001 }), ask(1)])
  expect(rows).toHaveProperty('answer')
  expect(third).toHaveProperty('answer')
})

test('in a big book, the map and the open number do not end what the other waits for', async () => {
  makeBig()
  const { send } = await start(people())
  const ask = (row: number, map?: true) => send({ type: 'cell', ref: { sheet: 'People', row, col: 1 }, ...(map && { map }) })
  const [first, second] = await Promise.all([ask(1002, true), ask(2002)])
  expect(first).toMatchObject({ answer: { value: 'Person 1002' } })
  expect(second).toMatchObject({ answer: { value: 'Person 2002' } })
})

// What a result is made from, and what may be tried

const formats = { rels: rel('rId20', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="14"/><xf numFmtId="20"/></cellXfs></styleSheet>` } }
const styled = (sheets: FixtureSheet[]) => new Blob([makeXlsx(sheets, formats)])
const at = (sheet: string, row: number, col: number) => ({ sheet, row, col })
const one = (sheet: string, row: number, col: number) => ({ sheet, r1: row, c1: col, r2: row, c2: col })

/** `In` has the typed numbers. `Out` adds them up and passes the sum on. */
const shop = () =>
  styled([
    {
      name: 'In',
      cells: {
        A1: { value: 'Rent' }, B1: { value: 100 },
        A2: { value: 'Food' }, B2: { value: 50 },
        A3: { value: 'Tax rate' }, B3: { value: 0.1, style: 1 },
        A4: { value: 'Opened' }, B4: { value: 46000, style: 2 },
        A5: { value: 'At' }, B5: { value: 0.5, style: 3 },
        A6: { value: 'Spare' }, B6: { value: 7 },
        A7: { value: 'Rent again' }, B7: { formula: 'B1', value: 100 },
      },
    },
    {
      name: 'Out',
      cells: {
        A1: { value: 'Costs' }, B1: { formula: 'SUM(In!B1:B2)', value: 150 },
        A2: { value: 'Twice' }, B2: { formula: 'B1*2', value: 300 },
        A3: { value: 'Steady' }, B3: { formula: 'In!B1*0+1', value: 1 },
        A4: { value: 'Apart' }, B4: { formula: 'In!B6*2', value: 14 },
        A5: { value: 'Copy' }, B5: { formula: 'In!B7', value: 100 },
      },
    },
  ])

test('a cell says what it is made from', async () => {
  const { cell } = await start(shop())
  // A copy of a copy names the typed number at its start, and that it is typed.
  expect((await cell('Out', 5, 2)).steps!.lines[0]).toMatchObject({ kind: 'result', source: { area: one('In', 1, 2), kind: 'typed' } })
  expect((await cell('Out', 1, 2)).steps).toEqual({
    how: 'added',
    lines: [
      { sign: '+', label: 'Rent', address: 'In!B1', area: one('In', 1, 2), value: '100', kind: 'typed', share: 1 },
      { sign: '+', label: 'Food', address: 'In!B2', area: one('In', 2, 2), value: '50', kind: 'typed', share: 0.5 },
    ],
  })
  // A copy of a copy leads to the typed number, through both.
  expect((await cell('Out', 5, 2)).steps).toEqual({
    how: 'copy',
    lines: [{ sign: '+', label: 'Rent again', address: 'In!B7', area: one('In', 7, 2), value: '100', trust: 'matched', source: { area: one('In', 1, 2), via: [at('In', 7, 2)], kind: 'typed' }, kind: 'result' }],
  })
  expect((await cell('Out', 2, 2)).steps).toMatchObject({ how: 'steps', lines: [{ sign: '*', address: 'B1', value: '150' }, { sign: '*', number: '2' }] })
  expect((await cell('Out', 3, 2)).steps).toBeUndefined()
  expect((await cell('In', 1, 2)).steps).toBeUndefined()
})

test('an empty cell in a chain is a line that shows empty, and the lines have a share', async () => {
  const { cell } = await start(made([{ name: 'S', cells: { A1: { value: 8 }, B1: { value: 2 }, D1: { formula: 'A1+B1+C1', value: 10 } } }]))
  expect((await cell('S', 1, 4)).steps!.lines).toMatchObject([{ share: 1 }, { share: 0.25 }, { value: 'empty', address: 'C1', share: 0 }])
})

test('a typed number that is not a date or time can be tried', async () => {
  const { cell } = await start(shop())
  expect((await cell('In', 1, 2)).tryable).toEqual({ value: 100 })
  expect((await cell('In', 3, 2)).tryable).toEqual({ value: 0.1, percent: true })
  for (const [sheet, row, col] of [['In', 4, 2], ['In', 5, 2], ['In', 1, 1], ['In', 9, 9], ['Out', 1, 2]] as const) expect([row, col, (await cell(sheet, row, col)).tryable]).toEqual([row, col, undefined])
})

const rent = [{ ref: at('In', 1, 2), value: 200 }]
const failed = { cannot: 'This change could not be worked out here. Your file is not changed.' }
/** Nothing was done, and what was tried before stays. */
const refused = { ...failed, kept: true }

test('nothing can be tried where no result matched, after a slow calculation, or in a big book', async () => {
  const unmatched = await start(made([{ name: 'S', cells: { A1: { value: 2 }, B1: { formula: 'A1*2', value: 9 } } }]))
  expect((await unmatched.cell('S', 1, 1)).tryable).toBeUndefined()
  expect(await unmatched.try([{ ref: at('S', 1, 1), value: 3 }])).toEqual(refused)

  vi.resetModules()
  let time = 0
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => (time += 6000))
  const slow = await start(shop())
  spy.mockRestore()
  expect((await slow.cell('In', 1, 2)).tryable).toBeUndefined()
  expect(await slow.try(rent)).toEqual(refused)

  vi.resetModules()
  makeBig()
  const big = await start(people())
  expect((await big.cell('People', 2, 2)).tryable).toBeUndefined()
  expect(await big.try([{ ref: at('People', 2, 2), value: 3 }])).toEqual(refused)
})

test('a typed number that cannot be tried says why, and a date says nothing', async () => {
  const typed = { A1: { value: 2 }, A2: { value: 46000, style: 2 } }
  const why = async (open: Awaited<ReturnType<typeof start>>, sheet = 'S') => {
    const found = [(await open.cell(sheet, 1, 1)).untried, (await open.cell(sheet, 2, 1)).untried]
    vi.resetModules()
    return found
  }
  expect(await why(await start(shop()), 'In')).toEqual([undefined, undefined])
  expect(await why(await start(styled([{ name: 'S', cells: typed }])))).toEqual(['unused', undefined])
  expect(await why(await start(styled([{ name: 'S', cells: { ...typed, B1: { formula: 'A1*2', value: 9 } } }])))).toEqual(['unconfirmed', undefined])
  let time = 0
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => (time += 6000))
  const slow = await start(styled([{ name: 'S', cells: { ...typed, B1: { formula: 'A1*2', value: 4 } } }]))
  spy.mockRestore()
  expect(await why(slow)).toEqual(['slow', undefined])
  vi.doMock('../../src/engine/engine', () => ({ openEngine: async () => broken(), knowsFunction: () => true }))
  expect(await why(await start(styled([{ name: 'S', cells: { ...typed, B1: { formula: 'A1*2', value: 4 } } }])))).toEqual(['failed', undefined])
  vi.doUnmock('../../src/engine/engine')
  vi.resetModules()
  makeBig()
  expect((await (await start(people())).cell('People', 2, 2)).untried).toBe('big')
})

// Trying numbers

/** All that the views get of every filled cell, and of the results. */
async function seen(open: Awaited<ReturnType<typeof start>>, sheets: string[], names = {}) {
  const rows = []
  for (const sheet of sheets) rows.push(await open.rows(sheet, 1, 1000))
  return { rows, ...(await open.rename(names)) }
}

test('a tried number shows in every answer, only where the text is another one', async () => {
  const open = await start(shop())
  const before = await seen(open, ['In', 'Out'])
  const tried = (await open.try(rent, at('In', 1, 2))) as Exclude<Tried, { cannot: string }>
  expect(tried.targets).toEqual([
    { sheet: 'Out', label: 'Twice', address: 'B2', area: one('Out', 2, 2), value: '300', now: '500', trust: 'matched' },
    { sheet: 'Out', label: 'Steady', address: 'B3', area: one('Out', 3, 2), value: '1', trust: 'matched' },
    { sheet: 'Out', label: 'Copy', address: 'B5', area: one('Out', 5, 2), value: '100', now: '200', trust: 'matched' },
  ])
  expect(tried.main!.find((r) => r.name === 'Twice')).toMatchObject({ value: '300', now: '500' })
  expect((await open.cell('Out', 2, 2)).parts).toMatchObject([{ value: '150', now: '250' }])

  const rows = await open.rows('Out', 1, 10)
  expect(rows.filter((c) => c.col === 2).map((c) => [c.text, c.now, c.unsure])).toEqual([
    ['150', '250', undefined],
    ['300', '500', undefined],
    // Reached, and the same.
    ['1', undefined, undefined],
    // Not reached.
    ['14', undefined, undefined],
    ['100', '200', undefined],
  ])
  expect((await open.rows('In', 1, 1))[1]).toMatchObject({ text: '100', now: '200' })
  const costs = await open.cell('Out', 1, 2)
  expect(costs).toMatchObject({ value: '150', now: '250', parts: [{ value: '' }] })
  expect(costs.steps!.lines).toMatchObject([{ value: '100', now: '200' }, { value: '50' }])
  expect(await open.cell('In', 1, 2)).toMatchObject({ value: '100', now: '200', tryable: { value: 100 } })
  expect((await open.area('Out', 1, 2, 2, 2)).cells).toMatchObject([{ value: '150', now: '250' }, { value: '300', now: '500' }])
  expect((await open.rename({})).main!.find((r) => r.name === 'Twice')).toMatchObject({ now: '500' })
  expect((await open.find('twice')).cells[0]).toMatchObject({ value: '300', now: '500' })

  // Each try is all the changes there are.
  await open.try([{ ref: at('In', 2, 2), value: 60 }])
  expect((await open.cell('Out', 2, 2)).now).toBe('320')
  expect((await open.cell('In', 1, 2)).now).toBeUndefined()

  expect(await open.try([], at('In', 1, 2))).toMatchObject({ targets: [{ label: 'Twice' }, { label: 'Steady' }, { label: 'Copy' }] })
  expect(await seen(open, ['In', 'Out'])).toEqual(before)
})

/** Three months, of which the first ones count: as many as B1 says. The others are empty texts. */
const months = () =>
  made([{ name: 'S', cells: { A1: { value: 'Months' }, B1: { value: 2 }, ...Object.fromEntries([1, 2, 3].flatMap((m) => [[`A${m + 2}`, { value: `Month ${m}` }], [`B${m + 2}`, { formula: `IF(B1>=${m},${m}*10,"")`, value: m < 3 ? m * 10 : '' }]])), A7: { value: 'Mean' }, B7: { formula: 'AVERAGE(B3:B5)', value: 15 } } }])

test('while a number is tried, a breakdown has the lines that lead to the tried number', async () => {
  const open = await start(months())
  const lines = async () => {
    const { value, now, steps } = await open.cell('S', 7, 2)
    return [value, now, steps?.lines.map((l) => 'label' in l && [l.label, l.value, l.now])]
  }
  expect(await lines()).toEqual(['15', undefined, [['Month 1', '10', undefined], ['Month 2', '20', undefined]]])
  await open.try([{ ref: at('S', 1, 2), value: 3 }])
  expect(await lines()).toEqual(['15', '20', [['Month 1', '10', undefined], ['Month 2', '20', undefined], ['Month 3', 'empty', '30']]])
  await open.try([{ ref: at('S', 1, 2), value: 1 }])
  expect(await lines()).toEqual(['15', '10', [['Month 1', '10', undefined]]])
  await open.try([])
  expect(await lines()).toEqual(['15', undefined, [['Month 1', '10', undefined], ['Month 2', '20', undefined]]])
})

test('the size beside each line follows the tried numbers, and says what it was', async () => {
  const open = await start(made([{ name: 'S', cells: { A1: { value: 10 }, B1: { value: 5 }, C1: { value: 5 }, D1: { formula: 'SUM(A1:C1)', value: 20 } } }]))
  await open.try([{ ref: at('S', 1, 1), value: 2.5 }])
  expect((await open.cell('S', 1, 4)).steps!.lines).toMatchObject([{ value: '10', now: '2.5', share: 0.25, was: 1 }, { value: '5', share: 0.5 }, { value: '5', share: 0.5 }])
})

test('asking what the same tries change calculates nothing again', async () => {
  const set = vi.fn()
  vi.doMock('../../src/engine/tried', async (original) => {
    const { openTrial, ...rest } = await original<typeof import('../../src/engine/tried')>()
    return { ...rest, openTrial: async (...given: Parameters<typeof openTrial>) => {
      const trial = await openTrial(...given)
      return { ...trial, set: (...edits: Parameters<typeof trial.set>) => (set(), trial.set(...edits)) }
    } }
  })
  const open = await start(shop())
  await open.try(rent)
  expect(await open.try(rent, at('In', 2, 2))).toMatchObject({ targets: [{ label: 'Twice', now: '500' }] })
  expect(set).toHaveBeenCalledTimes(1)
  await open.try([])
  expect(set).toHaveBeenCalledTimes(2)
})

test('a number that only formulas in a circle use still has something it changes', async () => {
  const open = await start(made([{ name: 'S', cells: { A1: { value: 2 }, B1: { formula: 'A1+C1*0', value: 2 }, C1: { formula: 'B1*1', value: 2 }, A3: { value: 3 }, B3: { formula: 'A3*2', value: 6 } } }]))
  expect((await open.try([], at('S', 1, 1))) as object).toMatchObject({ targets: [{ address: 'B1' }, { address: 'C1' }] })
})

test('only a typed number can be changed', async () => {
  const open = await start(shop())
  await open.try(rent)
  for (const edit of [{ ref: at('Out', 1, 2), value: 1 }, { ref: at('In', 1, 1), value: 1 }, { ref: at('In', 9, 9), value: 1 }, { ref: at('Gone', 1, 1), value: 1 }, { ref: at('In', 1, 2), value: NaN }])
    expect([edit.ref, await open.try([edit])]).toEqual([edit.ref, refused])
  // What was tried before stays.
  expect((await open.cell('Out', 1, 2)).now).toBe('250')
})

/** Results that all use A1, some of which Excel may not show as we do. */
const doubts = () =>
  made([
    {
      name: 'S',
      cells: {
        A1: { value: 10 },
        B1: { formula: 'A1+1', value: 99 },
        B2: { formula: 'B1+A1', value: 109 },
        B3: { formula: 'A1*2', value: 20 },
        B4: { formula: 'IF(A1>20,NA(),1)', value: 1 },
        B5: { formula: 'IF(A1>20,1/0,1)', value: 1 },
        B6: { formula: '_xlfn.CONFIDENCE.NORM(0.05,1,A1)', value: 0.6197950323045615 },
        B7: { formula: 'B6*2', value: 1.239590064609123 },
        B8: { formula: 'A1+2' },
        B9: { formula: 'A1*0+NA()', value: { error: '#N/A' } },
        C1: { value: 1 }, C2: { formula: 'C1+1', value: 2 },
      },
    },
  ])

test('a result that Excel may show otherwise is unsure, and never a plain number', async () => {
  const open = await start(doubts())
  // It is the try that doubts it, not the file.
  expect((await open.cell('S', 6, 2)).trust).toBe('matched')
  // Only what surely shows something else is counted as moved.
  expect(await open.try([{ ref: at('S', 1, 1), value: 30 }], at('S', 1, 1))).toMatchObject({ moved: 2, unsure: 6 })
  const rows = await open.rows('S', 1, 10)
  expect(Object.fromEntries(rows.map((c) => [`${'ABC'[c.col - 1]}${c.row}`, c.unsure ? 'unsure' : (c.now ?? '-')]))).toEqual({
    A1: '30',
    B1: 'unsure', B2: 'unsure',
    B3: '60',
    B4: 'unsure',
    B5: '#DIV/0!',
    B6: 'unsure', B7: 'unsure',
    B8: 'unsure',
    // An error that was one before.
    B9: '-',
    C1: '-', C2: '-',
  })
  expect(rows.filter((c) => c.unsure && c.now !== undefined)).toEqual([])
})

/** Only the engine that opens a file is told whether to calculate. */
const forTrying = (options: object | undefined) => !!options && !('calculate' in options)
/** The engine, with the one opened for trying changed by `change`. */
function engineFor(change: (engine: import('../../src/engine/engine').Engine) => void) {
  const opened: unknown[] = []
  vi.doMock('../../src/engine/engine', async (original) => {
    const real = await original<typeof import('../../src/engine/engine')>()
    return {
      ...real,
      openEngine: async (...args: Parameters<typeof real.openEngine>) => {
        const engine = await real.openEngine(...args)
        if (forTrying(args[2])) {
          opened.push(engine)
          change(engine)
        }
        return engine
      },
    }
  })
  return opened
}

test('when it cannot be told what a change reaches, every result it lists and every main result is unsure', async () => {
  engineFor((engine) => {
    const affected = engine.affected.bind(engine)
    engine.affected = (from) => ({ ...affected(from), complete: false })
  })
  const open = await start(shop())
  const tried = (await open.try(rent)) as Exclude<Tried, { cannot: string }>
  expect(tried.main!.map((r) => [r.name, r.unsure, r.now])).toEqual([
    ['Twice', true, undefined], ['Steady', true, undefined], ['Apart', true, undefined], ['Copy', true, undefined],
  ])
  expect((await open.cell('Out', 1, 2))).toMatchObject({ unsure: true })
  await open.try([])
  expect((await open.rename({})).main!.some((r) => r.unsure)).toBe(false)
})

test('the engine for trying is opened at the first try and kept', async () => {
  const opened = engineFor(() => {})
  const open = await start(shop())
  await open.try([], at('In', 1, 2))
  expect(opened).toHaveLength(0)
  await Promise.all([open.try(rent), open.try([{ ref: at('In', 1, 2), value: 300 }])])
  expect(opened).toHaveLength(1)
  // The last one wins.
  expect((await open.cell('Out', 1, 2)).now).toBe('350')
})

test('an engine that throws gives no numbers, and the next try works', async () => {
  let fail = true
  const opened = engineFor((engine) => {
    const calculate = engine.calculate.bind(engine)
    engine.calculate = () => {
      if (fail) throw new Error('the engine broke')
      calculate()
    }
  })
  const open = await start(shop())
  const before = await seen(open, ['In', 'Out'])
  expect(await open.try(rent)).toEqual(failed)
  expect(await seen(open, ['In', 'Out'])).toEqual(before)
  fail = false
  await open.try(rent)
  expect((await open.cell('Out', 1, 2)).now).toBe('250')
  // Also when it fails on a later try.
  fail = true
  expect(await open.try([{ ref: at('In', 1, 2), value: 1 }])).toEqual(failed)
  expect(await seen(open, ['In', 'Out'])).toEqual(before)
  expect(opened).toHaveLength(2)
  fail = false
  await open.try(rent)
  expect(opened).toHaveLength(3)
})

test('another file starts with nothing tried', async () => {
  let closed = 0
  engineFor((engine) => {
    const close = engine.close.bind(engine)
    engine.close = () => {
      closed++
      close()
    }
  })
  const open = await start(shop())
  const before = await seen(open, ['In', 'Out'])
  await open.try(rent)
  await open.open(shop())
  expect(closed).toBe(1)
  expect(await seen(open, ['In', 'Out'])).toEqual(before)
  await open.try(rent)
  expect((await open.cell('Out', 1, 2)).now).toBe('250')
})

test('without a main result in reach, the targets are results nothing reads, nearest sheet first', async () => {
  // Only `Total` has main results, and `X` does not feed them.
  const open = await start(
    made([
      { name: 'Far', cells: { A1: { value: 'Far' }, B1: { formula: 'Mid!A1+1', value: 3 } } },
      { name: 'Near', cells: { A1: { value: 'Near' }, B1: { formula: 'Mid!A1+2', value: 4 }, B2: { formula: 'Mid!A1+3', value: 5 }, B3: { formula: 'Mid!A1+4', value: 6 }, A9: { formula: 'B1', value: 4 } } },
      { name: 'Mid', cells: { A1: { value: 2 }, A2: { value: 'Lonely' }, B2: { value: 1 } } },
      { name: 'Total', cells: { A1: { value: 'Total' }, B1: { formula: 'Near!A9+Far!A1', value: 4 }, A2: { value: 1 } } },
    ]),
  )
  const targets = async (row: number, col: number) => ((await open.try([], at('Mid', row, col))) as Exclude<Tried, { cannot: string }>).targets.map((t) => `${t.sheet}!${t.address}`)
  expect(await targets(1, 1)).toEqual(['Total!B1'])
  expect(await targets(2, 2)).toEqual([])
})

test('targets that are not main results are at most 3', async () => {
  const hidden = await start(
    made([
      { name: 'Far', cells: { B1: { formula: 'Mid!A1+1', value: 3 } } },
      { name: 'Near', cells: { B1: { formula: 'Mid!A1+2', value: 4 }, B2: { formula: 'Mid!A1+3', value: 5 }, B3: { formula: 'Mid!A1+4', value: 6 } } },
      { name: 'Mid', cells: { A1: { value: 2 } } },
    ]),
  )
  const tried = (await hidden.try([], at('Mid', 1, 1))) as Exclude<Tried, { cannot: string }>
  expect(tried.main).toEqual([])
  // Results without a label are not main results.
  expect(tried.targets.map((t) => [t.sheet, t.address, t.label])).toEqual([['Near', 'B1', 'B1'], ['Near', 'B2', 'B2'], ['Near', 'B3', 'B3']])
})

type Told = Exclude<Tried, { cannot: string }>
const names = (list: { label: string }[]) => list.map((t) => t.label)

test('the numbers that are watched are told, and which of them the open one moves', async () => {
  const open = await start(shop())
  // Without a choice, the main results are watched.
  const first = (await open.try([], at('In', 1, 2))) as Told
  expect(names(first.watched)).toEqual(names(first.main!.map((r) => ({ label: r.name }))))
  expect(first.targets.every((t) => first.watched.some((w) => w.address === t.address && w.sheet === t.sheet))).toBe(true)
  expect(first).toMatchObject({ moved: 0 })
  expect(first).not.toHaveProperty('nearest')

  const chosen = [at('Out', 1, 2), at('Out', 4, 2)]
  const tried = (await open.try(rent, at('In', 1, 2), chosen)) as Told
  expect(tried.watched).toMatchObject([{ address: 'B1', now: '250' }, { address: 'B4', value: '14' }])
  // The 14 does not depend on it.
  expect(tried.targets).toMatchObject([{ address: 'B1', now: '250' }])
  // Costs, Twice, Copy and the rent copied beside it show something else, and Steady does not.
  expect(tried.moved).toBe(4)

  // None of the watched numbers moves, so the nearest results are told in their place.
  const other = (await open.try(rent, at('In', 1, 2), [at('Out', 4, 2)])) as Told
  expect(other).toMatchObject({ nearest: true, watched: [{ address: 'B4' }] })
  expect(names(other.targets)).toEqual(['Twice', 'Steady', 'Copy'])
  // Nothing is watched, and what is not in the file is left out.
  expect(await open.try(rent, at('In', 1, 2), [])).toMatchObject({ watched: [], nearest: true })
  expect(await open.try(rent, undefined, [at('Gone', 1, 1), at('Out', 99, 2), at('In', 1, 2)])).toMatchObject({ watched: [{ address: 'B1', value: '100', now: '200' }], targets: [], moved: 4 })
})

/** A price for 12 months, their total, and a share of it. */
const year = () => {
  const row = (r: number, formula: (letters: string) => string, value: number) => Object.fromEntries([...'BCDEFGHIJKLM'].map((c) => [`${c}${r}`, { formula: formula(c), value }]))
  const heads = Object.fromEntries([...'BCDEFGHIJKLM'].map((c, i) => [`${c}1`, { value: `M${i + 1}` }]))
  const cups = Object.fromEntries([...'BCDEFGHIJKLM'].map((c) => [`${c}2`, { value: 10 }]))
  return made([
    { name: 'In', cells: { A1: { value: 'Price' }, B1: { value: 3 }, A2: { value: 'Unused' }, B2: { value: 5 }, A3: { value: 'Extra' }, B3: { value: 1 } } },
    { name: 'Months', cells: { A1: { value: 'Item' }, ...heads, A2: { value: 'Cups' }, ...cups, A3: { value: 'Sales' }, ...row(3, (c) => `${c}2*In!$B$1`, 30), A4: { value: 'Double' }, ...row(4, (c) => `${c}3*2`, 60) } },
    { name: 'Year', cells: { A1: { value: 'Sales for the year' }, B1: { formula: 'SUM(Months!B3:M3)+In!B3', value: 361 } } },
  ])
}

test('what a number moves: next to it, in all, and the results at the end', async () => {
  const open = await start(year())
  const moves = (await open.moves(at('In', 1, 2)))!
  expect(moves).toMatchObject({
    next: { cells: 12, groups: [{ sheet: 'Months', address: 'B3:M3', label: 'Sales, M1 to M12', count: 12, moved: 0 }] },
    all: { cells: 25, groups: [{ address: 'B3:M3' }, { address: 'B4:M4', label: 'Double, M1 to M12' }, { sheet: 'Year', address: 'B1', count: 1, value: '361' }] },
    ends: [{ label: 'Sales for the year' }],
  })
  await open.try([{ ref: at('In', 1, 2), value: 4 }])
  expect((await open.moves(at('In', 1, 2)))!.all.groups).toMatchObject([{ moved: 12 }, { moved: 12 }, { moved: 1, now: '481' }])
  expect((await open.moves(at('In', 3, 2)))!.all).toMatchObject({ cells: 1, groups: [{ moved: 1 }] })
  expect(await open.moves(at('In', 2, 2))).toMatchObject({ next: { cells: 0, groups: [] }, all: { cells: 0, groups: [] }, ends: [] })
  // A name the reader gave is used here too.
  await open.rename({ [key(at('Year', 1, 2))]: 'My sales' })
  expect((await open.moves(at('In', 1, 2)))!.ends).toMatchObject([{ label: 'My sales' }])
})

test('the typed numbers to try are the ones that move a result, the most used first', async () => {
  const open = await start(year())
  const inputs = await open.inputs()
  expect(inputs.slice(0, 3)).toMatchObject([
    { sheet: 'In', label: 'Price', address: 'B1', value: '3', moves: 25 },
    { sheet: 'In', label: 'Extra', address: 'B3', moves: 1 },
    { sheet: 'Months', label: 'Cups, M1', address: 'B2', moves: 3 },
  ])
  expect(inputs).toHaveLength(12)
  expect(names(inputs)).not.toContain('Unused')
})

/** Seventy typed numbers with a formula beside each, and one result on another sheet. */
const beside = (result: string, value: number) =>
  styled([
    {
      name: 'In',
      cells: {
        ...Object.fromEntries(Array.from({ length: 70 }, (_, i) => [[`A${i + 1}`, { value: `Item ${i + 1}` }], [`B${i + 1}`, { value: i + 1 }], [`C${i + 1}`, { formula: `B${i + 1}*2`, value: 2 * (i + 1) }]]).flat()),
        A80: { value: 'Late' }, B80: { value: 3 }, A81: { value: 'Later' }, B81: { value: 4 },
      },
    },
    { name: 'Out', cells: { A1: { value: 'Total' }, B1: { formula: result, value } } },
  ])

test('a number that moves the result is offered, however many others are typed', async () => {
  const inputs = await (await start(beside('SUM(In!B80:B81)', 7))).inputs()
  expect(names(inputs)).toEqual(['Late', 'Later'])
  expect(inputs.every((input) => input.toResult)).toBe(true)
})

test('where none moves a result, the ones that move other numbers are offered', async () => {
  const inputs = await (await start(beside('COUNTA(In!A1:A3)', 3))).inputs()
  expect(inputs).toHaveLength(12)
  expect(inputs[0]).toMatchObject({ label: 'Item 1', moves: 1 })
  expect(inputs.some((input) => input.toResult)).toBe(false)
})

test('a formula that picks its cells while it works is not said to move with every number', async () => {
  const open = await start(
    made([{ name: 'S', cells: { A1: { value: 'Rent' }, B1: { value: 7 }, A2: { value: 'Double' }, B2: { formula: 'B1*2', value: 14 }, A3: { value: 'Picked' }, B3: { formula: 'INDIRECT(C1)', value: 7 }, A4: { value: 'Total' }, B4: { formula: 'B3+1', value: 8 }, C1: { value: 'B1' } } }]),
  )
  expect(await open.moves(at('S', 1, 2))).toMatchObject({ all: { cells: 1 }, ends: [{ address: 'B2' }] })
  expect(await open.inputs()).toMatchObject([{ label: 'Rent', moves: 1 }])
  // A number that only a hidden link leads to is not told as one that it moves.
  expect((await open.try([], at('S', 1, 2)) as { targets: { address: string }[] }).targets.map((t) => t.address)).not.toContain('B4')
  // A try counts whatever does change.
  expect(await open.try([{ ref: at('S', 1, 2), value: 9 }], at('S', 1, 2))).toMatchObject({ moved: 3 })
})

test('a very large file keeps too few formulas to say what a number moves', async () => {
  makeBig()
  const open = await start(people())
  expect(await open.moves(at('People', 2, 2))).toBeNull()
  expect(await open.inputs()).toEqual([])
  expect(await open.try([], undefined, [at('People', 2, 2)])).toMatchObject({ watched: [], targets: [], moved: 0 })
})

// Finding and checks

test('find gives the sheets and the cells that match', async () => {
  const { find } = await start(shop())
  expect(await find('rent')).toMatchObject({ sheets: [], more: false, cells: [{ sheet: 'In', label: 'Rent', address: 'B1', area: one('In', 1, 2), value: '100', kind: 'typed' }, { address: 'B7', trust: 'matched' }] })
  expect(await find('out')).toMatchObject({ sheets: ['Out'] })
  expect(await find('nothing here')).toEqual({ sheets: [], cells: [], more: false })
})

test('a newer find ends the older one', async () => {
  const cells = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`A${i + 1}`, { value: i }]))
  const { send } = await start(made([{ name: 'S', cells }]))
  let time = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (time += 1))
  const [first, second] = await Promise.all([send({ type: 'find', text: 'nothing' }), send({ type: 'find', text: '1999' })])
  expect(first).toMatchObject({ aborted: true })
  expect(second).toMatchObject({ answer: { cells: [{ address: 'A2000' }] } })
})

test('the overview has the checks in words, with the cell or sheet to show', async () => {
  const { overview, rename } = await start(
    made([
      { name: 'In', cells: { A1: { value: 1 } } },
      { name: 'Out', cells: { A1: { formula: 'In!A1', value: 1 }, A2: { formula: '1/0', value: { error: '#DIV/0!' } } } },
      { name: 'Old', cells: { A1: { value: 2 } } },
    ]),
  )
  expect(overview.things).toEqual([
    { id: '["error","Out",2,1]', kind: 'error', title: '1 cell on sheet Out shows the error #DIV/0!', why: 'The formula divides by zero or by an empty cell.', act: 'No other cell uses it, so no result is affected.', refs: [{ ...at('Out', 2, 1), name: 'A2', why: 'The formula divides by zero or by an empty cell.', act: 'No other cell uses it, so no result is affected.' }] },
    { id: '["alone","Old",1,1]', kind: 'alone', title: 'The sheet Old is not linked to the others', why: 'No formula connects it to another sheet, so changing it does not change a result elsewhere.', act: 'Ask whether it is still needed.', refs: [], sheets: ['Old'] },
  ])
  expect((await rename({})).things).toEqual(overview.things)
})

test('a check has all its cells, at most 100, with the names the person gave', async () => {
  const cells: Record<string, FixtureCell> = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`B${i + 1}`, { formula: '1/0', value: { error: '#DIV/0!' } }]))
  const { overview, rename } = await start(made([{ name: 'S', cells: { ...cells, A2: { value: 'Rent' } } }]))
  expect(overview.things[0]).toMatchObject({ title: '120 cells on sheet S show the error #DIV/0!' })
  expect(overview.things[0]!.refs).toHaveLength(100)
  expect(overview.things[0]!.refs[1]).toMatchObject({ row: 2, name: 'Rent' })
  expect((await rename({ [key(at('S', 2, 2))]: 'Mine' })).things[0]!.refs[1]).toMatchObject({ name: 'Mine' })
})

test('the overview says when a link may not be seen, and what a chart or a list uses', async () => {
  const of = async (formula: string) => {
    vi.resetModules()
    return (await start(made([{ name: 'S', cells: { A1: { formula, value: 1 }, B1: { value: 1 } } }]))).overview.unseen
  }
  expect(await of('B1+1')).toBe(false)
  expect(await of('INDIRECT("B1")')).toBe(true)
  expect(await of('OFFSET(B1,0,0)')).toBe(true)
  const rule = '<sheetData/><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>Old!$A$1:$A$2</formula1></dataValidation></dataValidations>'
  vi.resetModules()
  const { overview } = await start(made([{ name: 'Old', cells: { A1: { value: 1 } } }, { name: 'Form', xml: rule }]))
  expect([overview.unseen, overview.sheets.map((s) => s.named)]).toEqual([false, [true, true]])
})

test('opening and trying both use the engine that is not for saving, with our own IRR', async () => {
  // Made-up cash flows with a heavy loss; Excel gives this rate.
  const flows = Object.fromEntries([-1000, -298.26, -348.16, 31.16, 33.85, 22.15, 3.91, 38.37].map((value, i) => [`A${i + 1}`, { value }]))
  const open = await start(made([{ name: 'S', cells: { ...flows, B1: { formula: 'IRR(A1:A8)', value: -0.4161496411543065 }, C1: { formula: 'A2*1', value: -298.26 } } }]))
  // Opened for saving, the engine's own IRR gives up on so heavy a loss.
  expect((await open.cell('S', 1, 2)).trust).toBe('matched')
  expect(open.overview.results).toEqual({ matched: 2 })
  // To flows with an easy rate. Had the engine for trying not found the first one, this would be unsure.
  await open.try([2, 3, 4, 5, 6, 7, 8].map((row) => ({ ref: at('S', row, 1), value: 200 })))
  const tried = await open.cell('S', 1, 2)
  expect(tried.unsure).toBeUndefined()
  expect(tried.now).toMatch(/^0\.09/)
})

test('a try that waited behind a failed one does not use the dropped engine', async () => {
  let fail = true
  const opened = engineFor((engine) => {
    const calculate = engine.calculate.bind(engine)
    engine.calculate = () => {
      const failing = fail
      fail = false
      if (failing) throw new Error('the engine broke')
      calculate()
    }
  })
  const open = await start(shop())
  const before = await seen(open, ['In', 'Out'])
  const [first] = await Promise.all([open.try(rent), open.try(rent)])
  expect(first).toEqual(failed)
  expect(opened).toHaveLength(2)
  expect((await open.cell('Out', 1, 2)).now).toBe('250')
  await open.try([])
  expect(await seen(open, ['In', 'Out'])).toEqual(before)
})

/** What each filled cell of column B and beyond shows after A1 is tried as 30. */
async function after30(cells: Record<string, FixtureCell>) {
  const open = await start(made([{ name: 'S', cells: { A1: { value: 10 }, ...cells } }]))
  await open.try([{ ref: at('S', 1, 1), value: 30 }])
  const rows = await open.rows('S', 1, 100)
  return Object.fromEntries(rows.filter((c) => c.col > 1).map((c) => [`${'ABCD'[c.col - 1]}${c.row}`, c.unsure ? 'unsure' : (c.now ?? '-')]))
}

test('more functions that Excel works out otherwise are unsure', async () => {
  // Never taken, so that the result matches to begin with.
  const calls = ['CONFIDENCE(0.05,1,10)', 'CHITEST(A1:A2,A1:A2)', 'CRITBINOM(10,0.5,0.5)', 'TINV(0.05,10)', 'TDIST(1,10,2)', 'BETAINV(0.5,2,2)', 'CHIINV(0.5,2)', 'FINV(0.5,2,2)', 'MIRR(A1:A2,0.1,0.1)']
  const cells = Object.fromEntries(calls.map((call, i) => [`B${i + 1}`, { formula: `IF(A1>0,A1+1,${call})`, value: 11 }]))
  expect(await after30(cells)).toEqual(Object.fromEntries(calls.map((_, i) => [`B${i + 1}`, 'unsure'])))
})

test('a result that hides errors and became another kind of value is unsure, and what depends on it', async () => {
  const error = 'IF(A1>20,NA(),1)'
  expect(
    await after30({
      B1: { formula: `IFERROR(${error},"none")`, value: 1 },
      B2: { formula: `_xlfn.IFNA(${error},"none")`, value: 1 },
      B3: { formula: `IF(ISERROR(${error}),"none",1)`, value: 1 },
      B4: { formula: 'IF(ISERR(IF(A1>20,1/0,1)),"none",1)', value: 1 },
      B5: { formula: `IF(ISNA(${error}),"none",1)`, value: 1 },
      B6: { formula: 'IF(ISNUMBER(IF(A1>20,"x",1)),1,"none")', value: 1 },
      B7: { formula: 'IF(A1>20,ERROR.TYPE(NA())&"",1)', value: 1 },
      B8: { formula: `IFERROR(IF(A1>20,TRUE,1),0)`, value: 1 },
      C1: { formula: 'B1&"!"', value: '1!' },
      // Of the same kind as before.
      D1: { formula: 'IFERROR(A1*2,0)', value: 20 },
      // Another kind, with nothing that hides errors.
      D2: { formula: 'IF(A1>20,"high",1)', value: 1 },
    }),
  ).toEqual({ B1: 'unsure', B2: 'unsure', B3: 'unsure', B4: 'unsure', B5: 'unsure', B6: 'unsure', B7: 'unsure', B8: 'unsure', C1: 'unsure', D1: '60', D2: 'high' })
})

/** A what-if table over C1: each row puts its number from column B into A1. */
const whatIf = (edge: string) =>
  made([
    {
      name: 'S',
      xml:
        `<sheetData><row r="1"><c r="A1"><v>10</v></c><c r="C1"><f>${edge}</f><v>20</v></c><c r="E1"><f>IF(A1&gt;0,A1,TINV(0.05,A1))</f><v>10</v></c></row>` +
        '<row r="2"><c r="B2"><v>1</v></c><c r="C2"><f t="dataTable" ref="C2:C3" dt2D="0" dtr="0" r1="A1"/><v>2</v></c><c r="D2"><f>C2+1</f><v>3</v></c></row>' +
        '<row r="3"><c r="B3"><v>3</v></c><c r="C3"><v>6</v></c></row></sheetData>',
    },
  ])

test('a what-if table is unsure when its edge, or what that depends on, hides errors around a lookup that is not exact', async () => {
  const lookup = (exact: string) => `IFERROR(VLOOKUP(A1,G1:H3,2${exact}),0)`
  /** The edge is in C1, and `beside` in E1 for an edge that depends on it. The table tries 1 and 3 in A1. */
  const table = (edge: string, beside: string, values: [number, number, number]) =>
    made([
      {
        name: 'S',
        xml:
          `<sheetData><row r="1"><c r="A1"><v>10</v></c><c r="C1"><f>${edge}</f><v>${values[0]}</v></c><c r="E1"><f>${beside}</f><v>7</v></c><c r="G1"><v>1</v></c><c r="H1"><v>5</v></c></row>` +
          `<row r="2"><c r="B2"><v>1</v></c><c r="C2"><f t="dataTable" ref="C2:C3" dt2D="0" dtr="0" r1="A1"/><v>${values[1]}</v></c><c r="D2"><f>C2+1</f><v>${values[1] + 1}</v></c><c r="G2"><v>3</v></c><c r="H2"><v>6</v></c></row>` +
          `<row r="3"><c r="B3"><v>3</v></c><c r="C3"><v>${values[2]}</v></c><c r="G3"><v>10</v></c><c r="H3"><v>7</v></c></row></sheetData>`,
      },
    ])
  for (const [edge, beside] of [[lookup(''), '7'], ['E1*1', lookup('')]] as const) {
    vi.resetModules()
    const open = await start(table(edge, beside, [7, 5, 6]))
    await open.try([{ ref: at('S', 2, 2), value: 4 }])
    expect([edge, await open.cell('S', 2, 3), await open.cell('S', 2, 4)]).toMatchObject([edge, { trust: 'matched', unsure: true }, { trust: 'matched', unsure: true }])
  }
  // An exact lookup finds the same row in Excel, so the table says what it gives.
  vi.resetModules()
  const open = await start(table(lookup(',FALSE'), '7', [7, 5, 6]))
  await open.try([{ ref: at('S', 2, 2), value: 4 }])
  const tried = await open.cell('S', 2, 3)
  expect([tried.trust, tried.unsure]).toEqual(['matched', undefined])
})

test('a what-if table is unsure when its edge, or what that depends on, uses a risky function', async () => {
  for (const edge of ['IF(A1&gt;0,A1*2,TINV(0.05,A1))', 'E1*2']) {
    vi.resetModules()
    const open = await start(whatIf(edge))
    await open.try([{ ref: at('S', 2, 2), value: 4 }])
    expect([edge, await open.cell('S', 2, 3), await open.cell('S', 2, 4)]).toMatchObject([edge, { trust: 'matched', unsure: true }, { unsure: true }])
  }
  vi.resetModules()
  const open = await start(whatIf('A1*2'))
  await open.try([{ ref: at('S', 2, 2), value: 4 }])
  expect(await open.cell('S', 2, 3)).toMatchObject({ value: '2', now: '8' })
})

test('a waiting try opens nothing for a file that is no longer open', async () => {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  let [opened, closed] = [0, 0]
  vi.doMock('../../src/engine/engine', async (original) => {
    const real = await original<typeof import('../../src/engine/engine')>()
    return {
      ...real,
      openEngine: async (...args: Parameters<typeof real.openEngine>) => {
        if (!forTrying(args[2])) return real.openEngine(...args)
        opened++
        await gate
        const engine = await real.openEngine(...args)
        const close = engine.close.bind(engine)
        engine.close = () => {
          closed++
          close()
        }
        return engine
      },
    }
  })
  const open = await start(shop())
  const tries = [open.try(rent), open.try(rent)]
  await vi.waitFor(() => expect(opened).toBe(1))
  await open.open(shop())
  release()
  expect(await Promise.all(tries)).toEqual([failed, failed])
  await vi.waitFor(() => expect(closed).toBe(1))
  expect(opened).toBe(1)
  expect((await open.cell('Out', 1, 2)).now).toBeUndefined()
})

test('a real change is shown, however small beside the number it is in', async () => {
  const open = await start(made([{ name: 'S', cells: { A1: { value: 100 }, A2: { value: 1234567790 }, B1: { formula: 'A1+A2', value: 1234567890 } } }]))
  await open.try([{ ref: at('S', 1, 1), value: 150 }])
  expect((await open.cell('S', 1, 2)).now).toBe('1234567940')

  vi.resetModules()
  const tiny = await start(made([{ name: 'S', cells: { B1: { value: 2e-9 }, C1: { formula: 'B1*3', value: 6e-9 } } }]))
  await tiny.try([{ ref: at('S', 1, 2), value: 4e-9 }])
  expect((await tiny.cell('S', 1, 3)).now).toBe('1.2e-8')
})

test('noise around nothing is not shown as a change', async () => {
  const zero = { rels: rel('rId20', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts><numFmt numFmtId="164" formatCode="0;(0)"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>` } }
  // The sine of a half turn is noise above nothing, and of a whole turn below it.
  const open = await start(new Blob([makeXlsx([{ name: 'S', cells: { A1: { value: 1 }, B1: { formula: 'SIN(PI()*A1)', value: Math.sin(Math.PI), style: 1 } } }], zero)]))
  expect((await open.cell('S', 1, 2)).trust).toBe('matched')
  await open.try([{ ref: at('S', 1, 1), value: 2 }])
  expect((await open.cell('S', 1, 2)).now).toBeUndefined()
})

/** Keys 3, 4 and 5 in E with their numbers in F, and `formula` in B1, which looks the number in A1 up. */
async function lookup(formula: string, value: number) {
  vi.resetModules()
  const cells = { A1: { value: 4 }, E1: { value: 3 }, F1: { value: 10 }, E2: { value: 4 }, F2: { value: 20 }, E3: { value: 5 }, F3: { value: 30 }, B1: { formula, value } }
  return start(made([{ name: 'S', cells }]))
}

test('a lookup that need not be exact, with its errors hidden, is unsure when it changes', async () => {
  for (const formula of ['IFERROR(VLOOKUP(A1,E1:F3,2),0)', 'IFERROR(VLOOKUP(A1,E1:F3,2,TRUE),0)', 'IFERROR(INDEX(F1:F3,MATCH(A1,E1:E3)),0)']) {
    const open = await lookup(formula, 20)
    await open.try([{ ref: at('S', 1, 5), value: 9 }])
    const shows = await open.cell('S', 1, 2)
    expect([formula, shows.trust, shows.unsure, shows.now]).toEqual([formula, 'matched', true, undefined])
  }
  for (const formula of ['IFERROR(VLOOKUP(A1,E1:F3,2,FALSE),0)', 'IFERROR(VLOOKUP(A1,E1:F3,2, 0),0)', 'IFERROR(INDEX(F1:F3,MATCH(A1,E1:E3,0)),0)', '_xlfn.IFNA(_xlfn.XLOOKUP(A1,E1:E3,F1:F3),0)']) {
    const open = await lookup(formula, 20)
    await open.try([{ ref: at('S', 1, 1), value: 5 }])
    const shows = await open.cell('S', 1, 2)
    expect([formula, shows.trust, shows.unsure, shows.now]).toEqual([formula, 'matched', undefined, '30'])
  }
})

test('a rate of return the engine finds only the hard way is unsure, with all that reads it', async () => {
  const flows = [-1000, 200, 300, 400, 250, 150]
  const open = await start(
    made([
      {
        name: 'S',
        cells: {
          ...Object.fromEntries(flows.map((value, i) => [`A${i + 1}`, { value }])),
          B1: { formula: 'IFERROR(IRR(A1:A6),"n/a")', value: 0.0976596738063993 },
          B2: { formula: 'B1*100', value: 9.76596738063993 },
          B3: { formula: 'A2*2', value: 400 },
        },
      },
    ]),
  )
  const shows = async () => (await open.rows('S', 1, 3)).filter((c) => c.col === 2).map((c) => (c.unsure ? 'unsure' : (c.now ?? '-')))
  // A heavy loss, for which only the search for a change of sign finds a rate.
  const hard = [2, 3, 4, 5, 6].map((row) => ({ ref: at('S', row, 1), value: 5 }))
  await open.try(hard)
  expect(await shows()).toEqual(['unsure', 'unsure', '10'])
  await open.try([{ ref: at('S', 2, 1), value: 250 }])
  expect(await shows()).toEqual([expect.stringMatching(/^0\.116/), expect.stringMatching(/^11\.6/), '500'])
})

test('a what-if table is unsure when a rate in it was found only the hard way, with all that reads it', async () => {
  // Each row puts its number from column C into B1, which every flow after the first is multiplied by.
  const flow = (row: number, value: number) => `<c r="A${row}"><f>B1*${value}</f><v>${value}</v></c>`
  // In E1 the rate is one step further from the edge.
  for (const edge of ['IRR(A1:A6)', 'E1*1']) {
    vi.resetModules()
    const open = await start(
      made([
        {
          name: 'S',
          xml:
            `<sheetData><row r="1"><c r="A1"><v>-1000</v></c><c r="B1"><v>1</v></c><c r="D1"><f>${edge}</f><v>0.0976596738063993</v></c><c r="E1"><f>IRR(A1:A6)</f><v>0.0976596738063993</v></c></row>` +
            `<row r="2">${flow(2, 200)}<c r="C2"><v>1</v></c><c r="D2"><f t="dataTable" ref="D2:D3" dt2D="0" dtr="0" r1="B1"/><v>0.0976596738063993</v></c></row>` +
            `<row r="3">${flow(3, 300)}<c r="C3"><v>1.1</v></c><c r="D3"><v>0.136781440661746</v></c><c r="E3"><f>D3*100</f><v>13.6781440661746</v></c></row>` +
            `<row r="4">${flow(4, 400)}</row><row r="5">${flow(5, 250)}</row><row r="6">${flow(6, 150)}</row></sheetData>`,
        },
      ]),
    )
    const tries = async (value: number) => {
      await open.try([{ ref: at('S', 3, 3), value }])
      return [await open.cell('S', 3, 4), await open.cell('S', 3, 5)]
    }
    // Only the search for a change of sign finds this rate, -0.6924285709.
    const hard = await tries(0.01)
    expect([edge, ...hard]).toMatchObject([edge, { trust: 'matched', unsure: true }, { trust: 'matched', unsure: true }])
    expect(hard.map((c) => c.now)).toEqual([undefined, undefined])
    const easy = await tries(1.2)
    expect(easy.map((c) => [c.now, c.unsure])).toEqual([[expect.stringMatching(/^0\.1/), undefined], [expect.stringMatching(/^1\d\./), undefined]])
    await open.try([])
    for (const col of [4, 5]) {
      const back = await open.cell('S', 3, col)
      expect([back.now, back.unsure]).toEqual([undefined, undefined])
    }
  }
})

test('a lookup that need not be exact, with its errors hidden, is unsure also when it gives the same', async () => {
  const cells = { A1: { value: 4 }, E1: { value: 5 }, F1: { value: 10 }, E2: { value: 6 }, F2: { value: 20 }, E3: { value: 7 }, F3: { value: 30 } }
  const open = await start(made([{ name: 'S', cells: { ...cells, B1: { formula: 'IFERROR(VLOOKUP(A1,E1:F3,2),0)', value: 0 } } }]))
  await open.try([{ ref: at('S', 2, 5), value: 4 }])
  expect(await open.cell('S', 1, 2)).toMatchObject({ trust: 'matched', unsure: true })
})

test('one more in a very large number still shows', async () => {
  const open = await start(made([{ name: 'S', cells: { A1: { value: 100 }, A2: { value: 1234567890022 }, B1: { formula: 'A1+A2', value: 1234567890122 } } }]))
  await open.try([{ ref: at('S', 1, 1), value: 101 }])
  expect((await open.cell('S', 1, 2)).now).toBe('1234567890123')
})

/** A1 is looked up in G1:H3. `cells` are the formulas over it, with what Excel stored. */
const lookedUp = (input: number, cells: Record<string, [formula: string, value: FixtureCell['value']]>) =>
  made([
    {
      name: 'S',
      cells: {
        A1: { value: input }, G1: { value: 1 }, H1: { value: 5 }, G2: { value: 3 }, H2: { value: 6 }, G3: { value: 10 }, H3: { value: 7 }, K1: { value: 1 },
        ...Object.fromEntries(Object.entries(cells).map(([at, [formula, value]]) => [at, { formula, value }])),
      },
    },
  ])
const na = { error: '#N/A' }

test('a lookup that is not exact makes what hides its error unsure, also from other cells', async () => {
  const look = (exact: string) => `VLOOKUP(A1,G1:H3,2${exact})`
  // Nothing is found for 0, so the file holds #N/A, and what hides it shows 0.
  const chains: ((exact: string) => Record<string, [string, FixtureCell['value']]>)[] = [
    (exact) => ({ C1: [look(exact), na], E1: ['IFERROR(C1,0)', 0], F1: ['E1+1', 1] }),
    (exact) => ({ C1: [look(exact), na], E1: ['IF(ISNA(C1),0,C1)', 0], F1: ['E1+1', 1] }),
    // Two cells away.
    (exact) => ({ C1: [look(exact), na], D1: ['C1*1', na], E1: ['IFERROR(D1,0)', 0], F1: ['E1+1', 1] }),
  ]
  for (const [i, chain] of chains.entries()) {
    for (const exact of ['', ',FALSE']) {
      vi.resetModules()
      const open = await start(lookedUp(0, chain(exact)))
      await open.try([{ ref: at('S', 1, 1), value: 3 }])
      const [hides, after] = [await open.cell('S', 1, 5), await open.cell('S', 1, 6)]
      const told = exact ? { trust: 'matched', now: '6' } : { trust: 'matched', unsure: true }
      expect([i, exact, hides.trust, hides.unsure, hides.now, after.unsure]).toEqual([i, exact, 'matched', exact ? undefined : true, told.now, exact ? undefined : true])
    }
  }
})

test('what hides an error stays plain when the try does not reach the lookup', async () => {
  const open = await start(lookedUp(3, { C1: ['VLOOKUP(A1,G1:H3,2)', 6], E1: ['IFERROR(C1,0)+K1', 7] }))
  await open.try([{ ref: at('S', 1, 11), value: 2 }])
  expect(await open.cell('S', 1, 5)).toMatchObject({ trust: 'matched', now: '8' })
  expect((await open.cell('S', 1, 5)).unsure).toBeUndefined()
})

test('a what-if table is unsure when its edge hides an error of a lookup in another cell', async () => {
  const table = (edge: string, beside: string, values: [number, number, number]) =>
    made([
      {
        name: 'S',
        xml:
          `<sheetData><row r="1"><c r="A1"><v>10</v></c><c r="C1"><f>${edge}</f><v>${values[0]}</v></c><c r="E1"><f>${beside}</f><v>7</v></c><c r="G1"><v>1</v></c><c r="H1"><v>5</v></c></row>` +
          `<row r="2"><c r="B2"><v>1</v></c><c r="C2"><f t="dataTable" ref="C2:C3" dt2D="0" dtr="0" r1="A1"/><v>${values[1]}</v></c><c r="G2"><v>3</v></c><c r="H2"><v>6</v></c></row>` +
          `<row r="3"><c r="B3"><v>3</v></c><c r="C3"><v>${values[2]}</v></c><c r="G3"><v>10</v></c><c r="H3"><v>7</v></c></row></sheetData>`,
      },
    ])
  const loose = 'VLOOKUP(A1,G1:H3,2)'
  const cases: [edge: string, beside: string, values: [number, number, number], unsure: true | undefined][] = [
    ['IFERROR(E1,0)', loose, [7, 5, 6], true],
    ['IF(ISNA(E1),0,E1)', loose, [7, 5, 6], true],
    ['IFERROR(E1,0)', 'VLOOKUP(A1,G1:H3,2,FALSE)', [7, 5, 6], undefined],
    ['IF(ISNA(E1),0,E1)', 'VLOOKUP(A1,G1:H3,2,FALSE)', [7, 5, 6], undefined],
    // The table does not depend on the lookup beside it.
    ['A1*2', `IFERROR(${loose},0)`, [20, 2, 6], undefined],
  ]
  for (const [edge, beside, values, unsure] of cases) {
    vi.resetModules()
    // An exact lookup needs a number that is in the list.
    const exact = beside.includes('FALSE')
    const open = await start(table(edge, beside, values))
    await open.try([{ ref: at('S', 2, 2), value: exact ? 10 : 4 }])
    const tried = await open.cell('S', 2, 3)
    expect([edge, beside, tried.unsure]).toEqual([edge, beside, unsure])
  }
})

test('a lookup that is not exact and gives an error is unsure, also when the file holds that error', async () => {
  // Excel finds 100 for 2 in this list, which is not sorted.
  const list = Object.fromEntries([2, 9, 3, 4, 8].flatMap((value, i) => [[`A${i + 3}`, { value }], [`B${i + 3}`, { value: (i + 1) * 100 }]]))
  for (const exact of ['', ',FALSE']) {
    vi.resetModules()
    const open = await start(made([{ name: 'S', cells: { ...list, A1: { value: 1 }, C1: { formula: `VLOOKUP(A1,A3:B7,2${exact})`, value: na }, D1: { formula: 'COUNT(C1)', value: 0 }, E1: { formula: 'SUMIF(C1,">0")', value: 0 } } }]))
    await open.try([{ ref: at('S', 1, 1), value: 2 }])
    const seen = [await open.cell('S', 1, 3), await open.cell('S', 1, 4), await open.cell('S', 1, 5)]
    expect([exact, ...seen.map((c) => [c.trust, c.unsure, c.now])]).toEqual(
      exact ? [exact, ['matched', undefined, '100'], ['matched', undefined, '1'], ['matched', undefined, '100']] : [exact, ['matched', true, undefined], ['matched', true, undefined], ['matched', true, undefined]],
    )
  }
})

/** A what-if table in C2:C3 that tries 1 and 3 in A1, with its edge in C1 and `beside` in E1. */
const tableOver = (edge: string, beside: string, values: [number | string, number | string, number | string], stored: number | string = 7) =>
  made([
    {
      name: 'S',
      xml:
        `<sheetData><row r="1"><c r="A1"><v>10</v></c><c r="C1"><f>${edge}</f><v>${values[0]}</v></c><c r="E1"${typeof stored === 'string' ? ' t="str"' : ''}><f>${beside}</f><v>${stored}</v></c><c r="G1"><v>1</v></c><c r="H1"><v>5</v></c></row>` +
        `<row r="2"><c r="B2"><v>1</v></c><c r="C2"><f t="dataTable" ref="C2:C3" dt2D="0" dtr="0" r1="A1"/><v>${values[1]}</v></c><c r="G2"><v>3</v></c><c r="H2"><v>6</v></c></row>` +
        `<row r="3"><c r="B3"><v>3</v></c><c r="C3"><v>${values[2]}</v></c><c r="G3"><v>10</v></c><c r="H3"><v>7</v></c></row></sheetData>`,
    },
  ])
const tableTried = async (file: Blob) => {
  vi.resetModules()
  const open = await start(file)
  await open.try([{ ref: at('S', 2, 2), value: 10 }])
  return open.cell('S', 2, 3)
}

test('a what-if table behind a lookup that is not exact is unsure, also when nothing hides an error', async () => {
  for (const [exact, unsure] of [['', true], [',FALSE', undefined]] as const) {
    // An exact lookup finds neither 1 nor 3 as they stand here, so its table counts none.
    const tried = await tableTried(tableOver('COUNT(E1)', `VLOOKUP(A1,G1:H3,2${exact})`, exact ? [1, 1, 1] : [1, 1, 1]))
    expect([exact, tried.unsure]).toEqual([exact, unsure])
  }
})

test('TEXT alone does not make a what-if table unsure', async () => {
  const tried = await tableTried(tableOver('LEN(E1)', 'TEXT(A1,"0")', [2, 1, 1], '10'))
  expect([tried.trust, tried.unsure]).toEqual(['matched', undefined])
})

test('a file that rounds every number to what it shows is not tried, also when the page asks', async () => {
  const open = await start(new Blob([makeXlsx([{ name: 'S', cells: { A1: { value: 2 }, B1: { formula: 'A1*2', value: 4 } } }], { book: '<calcPr fullPrecision="0"/>' })]))
  const cell = await open.cell('S', 1, 1)
  expect([cell.untried, cell.tryable]).toEqual(['rounded', undefined])
  expect(await open.try([{ ref: at('S', 1, 1), value: 3 }])).toMatchObject({ cannot: expect.any(String), kept: true })
})

test('a typed number says what else than a formula may use it, on its own sheet too', async () => {
  const data = '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="C1"><v>5</v></c></row><row r="2"><c r="A2"><v>2</v></c><c r="B2"><f>A2*2</f><v>4</v></c></row></sheetData>'
  const uses = async (xml: string, extras = {}) => {
    vi.resetModules()
    const open = await start(new Blob([makeXlsx([{ name: 'S', xml: data + xml }], extras)]))
    return [(await open.cell('S', 1, 1)).mayUse, (await open.cell('S', 1, 3)).mayUse]
  }
  const list = (from: string) => `<dataValidations count="1"><dataValidation type="list" sqref="D1"><formula1>${from}</formula1></dataValidation></dataValidations>`
  const rule = (inside: string) => `<conditionalFormatting sqref="A1:A2"><cfRule priority="1" ${inside}</cfRule></conditionalFormatting>`
  expect(await uses('')).toEqual([undefined, undefined])
  expect(await uses(list('$A$1:$A$2'))).toEqual(['other', undefined])
  expect(await uses(`<conditionalFormatting sqref="B2"><cfRule type="cellIs" priority="1" operator="greaterThan"><formula>$C$1</formula></cfRule></conditionalFormatting>`)).toEqual([undefined, 'other'])
  // These colour each cell by what all the others hold.
  for (const inside of ['type="colorScale"><colorScale/>', 'type="dataBar"><dataBar/>', 'type="top10" rank="1">', 'type="duplicateValues">']) expect(await uses(rule(inside))).toEqual(['other', undefined])
  expect(await uses('', { book: '<definedNames><definedName name="Rate">S!$C$1</definedName></definedNames>' })).toEqual([undefined, 'other'])
  const drawn = (links: string) => ({
    parts: {
      'xl/worksheets/_rels/sheet1.xml.rels': rels(rel('rId1', 'drawing', '../drawings/drawing1.xml')),
      'xl/drawings/drawing1.xml': '<wsDr/>',
      'xl/drawings/_rels/drawing1.xml.rels': links,
      'xl/charts/chart1.xml': '<chartSpace><f>S!$A$1:$A$2</f></chartSpace>',
    },
  })
  expect(await uses('', drawn(rels(rel('rId1', 'chart', '../charts/chart1.xml'))))).toEqual(['other', undefined])
  // So it is for a result, which cannot be tried.
  vi.resetModules()
  const result = await start(new Blob([makeXlsx([{ name: 'S', cells: { A1: { formula: '1+1', value: 2 }, A2: { formula: 'A1', value: 2 } }}], drawn(rels(rel('rId1', 'chart', '../charts/chart1.xml'))))]))
  expect((await result.cell('S', 2, 1)).mayUse).toBe('other')
  // Some links cannot be seen, so nothing is said for sure.
  expect(await uses('', drawn('<Relationships><Relationship'))).toEqual(['unseen', 'unseen'])
  expect(await uses(list('INDIRECT("A1")'))).toEqual(['unseen', 'unseen'])
})

// A file that was saved again while it is open here

const CHANGED = 'This file was changed, moved or deleted since you opened it. Open it again to see it as it is now.'
/** A file on disk. Once `next` is set, reading it is refused, as in Chromium, or gives what is there now, as in Firefox. */
class OnDisk extends Blob {
  next?: 'refused' | Blob
  constructor(readonly first: Blob, bytes: BlobPart) {
    super([bytes])
  }
  #now() {
    if (this.next === 'refused') throw new DOMException('The requested file could not be read', 'NotReadableError')
    return this.next
  }
  override async arrayBuffer() {
    return this.#now()?.arrayBuffer() ?? super.arrayBuffer()
  }
  override slice(from?: number, to?: number) {
    if (this.next === 'refused') return { arrayBuffer: async () => this.#now() } as unknown as Blob
    return this.next ? this.next.slice(from, to) : super.slice(from, to)
  }
}
const onDisk = async (first: Blob) => new OnDisk(first, await first.arrayBuffer())
const priced = (price: number) => made([{ name: 'S', cells: { A1: { value: 'Price' }, B1: { value: price }, C1: { formula: 'B1*2', value: price * 2 } } }])

test.each(['refused', 'other numbers'])('a try after the file was saved again says so, when reading it is %s', async (how) => {
  const disk = await onDisk(priced(10))
  const open = await start(disk)
  disk.next = how === 'refused' ? how : priced(11)
  expect(await open.try([{ ref: at('S', 1, 2), value: 12 }])).toEqual({ cannot: CHANGED })
  expect(await open.cell('S', 1, 3)).toMatchObject({ value: '20' })
  expect((await open.cell('S', 1, 3)).now).toBeUndefined()
})

test('a try that fails while the file is still the same does not say that it changed', async () => {
  const disk = await onDisk(priced(10))
  const open = await start(disk)
  disk.arrayBuffer = async () => broken()
  expect(await open.try([{ ref: at('S', 1, 2), value: 12 }])).toEqual(failed)
})

test.each(['refused', 'other numbers'])('rows, cells and lists of a large file say that it was saved again, when reading it is %s', async (how) => {
  makeBig()
  const disk = await onDisk(people())
  const open = await start(disk)
  disk.next = how === 'refused' ? how : priced(11)
  const asks: Ask[] = [{ type: 'rows', sheet: 'People', from: 1, to: 5 }, { type: 'cell', ref: at('People', 2, 1) }, { type: 'area', sheet: 'People', area: { sheet: 'People', r1: 1, c1: 1, r2: 3, c2: 2 } }]
  for (const ask of asks) expect(await open.send(ask)).toMatchObject({ error: CHANGED })
})

test('a file saved again while it is being opened is not shown', async () => {
  const disk = await onDisk(priced(10))
  vi.doMock('../../src/engine/trust', async (original) => {
    disk.next = priced(11)
    return original()
  })
  await expect(start(disk)).rejects.toThrow(CHANGED)
})

test('during a try, what is shown now is found as well as the number of the file', async () => {
  const open = await start(shop())
  await open.try(rent)
  const found = async (text: string) => (await open.find(text)).cells.map((c) => `${c.sheet}!${c.address} ${c.value} ${c.now ?? ''}`)
  expect(await found('200')).toContain('In!B1 100 200')
  expect(await found('250')).toContain('Out!B1 150 250')
  expect(await found('150')).toContain('Out!B1 150 250')
  await open.try([])
  expect(await found('250')).toEqual([])
})

test('a text that a try gives is found, and a minus asks for what is below zero now', async () => {
  const open = await start(made([{ name: 'S', cells: { B1: { value: 10 }, C1: { formula: 'B1-20', value: -10 }, D1: { formula: 'IF(B1>50,"Plenty","Short")', value: 'Short' } } }]))
  await open.try([{ ref: at('S', 1, 2), value: 90 }])
  const found = async (text: string) => (await open.find(text)).cells.map((c) => c.address)
  expect(await found('plenty')).toEqual(['D1'])
  expect(await found('short')).toEqual(['D1'])
  expect(await found('70')).toEqual(['C1'])
  expect(await found('-70')).toEqual([])
  expect(await found('-10')).toEqual(['C1'])
})

test('lists say one value once, and a range only as the cells show it in order', async () => {
  const formats = ['0', 'mm:ss', 'h:mm', '0.00', 'd mmm', 'd mmm yyyy', '0;0', 'ddd', 'h:mm AM/PM', '#,##0;(#,##0);"-"', '"Rs."#,##0', '"INV-"0000', '0;-0;;@', '#,##0;[Red]#,##0']
  const extras = { rels: rel('rId20', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts>${formats.map((f, i) => `<numFmt numFmtId="${200 + i}" formatCode="${f.replaceAll('"', '&quot;')}"/>`).join('')}</numFmts><cellXfs>${formats.map((_, i) => `<xf numFmtId="${200 + i}"/>`).join('')}</cellXfs></styleSheet>` } }
  const holds = async (...values: [value: string | number, style?: number][]) => {
    vi.resetModules()
    const cells: Record<string, FixtureCell> = { A1: { value: 'Item' }, B1: { value: 'Value' }, C1: { value: 'Note' } }
    values.forEach(([value, style], i) => Object.assign(cells, { [`A${i + 2}`]: { value: `I${i}` }, [`B${i + 2}`]: { value, ...(style !== undefined && { style }) }, [`C${i + 2}`]: { value: 'n' } }))
    return (await start(new Blob([makeXlsx([{ name: 'S', cells }], extras)]))).overview.lists[0]!.columns[1]!.holds
  }
  // One text.
  expect(await holds([5], [5], [5], [5], [5])).toBe('All show 5')
  expect(await holds([5.1, 0], [5.4, 0], [5.2, 0], [5.3, 0], [4.9, 0])).toBe('All show 5')
  expect(await holds([5.1, 0], [5.4, 0], [5.2, 3], [5.3, 0], [4.9, 0])).toBe('5 different values')
  expect(await holds([5, 0], [5, 3], [5, 0], [5, 3], [5, 0])).toBe('The same number, shown in different ways')
  // 0:43:12 and 12:00:00, which read as 43:12 and 12:00.
  expect(await holds([0.03, 1], [0.5, 2], [0.1, 2], [0.2, 2], [0.3, 2])).toBe('5 different values')
  // 0:10:00 and 1:20:00, with 0:43:12 between them.
  expect(await holds([1 / 144, 1], [1 / 18, 1], [0.03, 1], [0.031, 1], [0.032, 1])).toBe('5 different values')
  expect(await holds([1 / 144, 1], [1 / 72, 1], [0.01, 1], [0.011, 1], [0.012, 1])).toBe('Times from 10:00 to 20:00')
  expect(await holds([0.375, 8], [0.75, 8], [0.5, 8], [0.6, 8], [0.7, 8])).toBe('Times from 9:00 AM to 6:00 PM')
  // 15 November and 3 February of the next year.
  expect(await holds([46341, 4], [46421, 4], [46350, 4], [46360, 4], [46370, 4])).toBe('5 different values')
  expect(await holds([46341, 5], [46421, 5], [46350, 5], [46360, 5], [46370, 5])).toBe('Dates from 15 Nov 2026 to 3 Feb 2027')
  expect(await holds([46341, 7], [46345, 7], [46342, 7], [46343, 7], [46344, 7])).toBe('5 different values')
  // -9 without its minus.
  expect(await holds([-9, 6], [20, 6], [3, 6], [4, 6], [5, 6])).toBe('5 different values')
  expect(await holds([-1200, 9], [3000, 9], [0, 9], [4, 9], [5, 9])).toBe('Numbers from (1,200) to 3,000')
  // A point or a hyphen after letters belongs to the letters.
  expect(await holds([500, 10], [1200, 10], [600, 10], [700, 10], [800, 10])).toBe('Numbers from Rs.500 to Rs.1,200')
  expect(await holds([1, 11], [5, 11], [2, 11], [3, 11], [4, 11])).toBe('Numbers from INV-0001 to INV-0005')
  // -8 shows as 8.
  expect(await holds([-9, 0], [2, 0], [-8, 6], [0, 0], [1, 0])).toBe('5 different values')
  // -500 shows as a red 500, and -0.3 as 0.
  expect(await holds([-500, 13], [1200, 13], [700, 13], [-0.3, 13], [900, 13])).toBe('5 different values')
  // Zeros that are not shown.
  expect(await holds([0, 12], [12, 12], [3, 12], [4, 12], [5, 12])).toBe('5 different values')
  expect(await holds([0, 12], [0, 12], [0, 12], [0, 12], [0, 12])).toBe('Numbers that the cells do not show')
})

const mixed = () =>
  made([
    { name: 'In', cells: { A1: { value: 'Price' }, B1: { value: 2 }, A2: { value: 'Broken' }, B2: { formula: '1/0', value: { error: '#DIV/0!' } }, A3: { value: 'Cups' }, B3: { value: 10 }, C3: { formula: 'B3*B1', value: 20 } } },
    { name: 'Out', cells: { A1: { value: 'Sales' }, B1: { formula: 'In!C3*2', value: 40 } } },
  ])

test('cells are found by what they are, with words or without, on one sheet or on all', async () => {
  const open = await start(mixed())
  const names = async (text: string, only?: Only) => (await open.find(text, only)).cells.map((c) => `${c.sheet}!${c.address}`)
  expect(await names('', { show: 'typed' })).toEqual(['In!B1', 'In!B3'])
  expect(await names('cups', { show: 'typed' })).toEqual(['In!B3'])
  expect(await names('', { show: 'error' })).toEqual(['In!B2'])
  expect(await names('', { show: 'result', sheet: 'Out' })).toEqual(['Out!B1'])
  expect(await names('', { show: 'watched' })).toEqual(['Out!B1'])
  expect(await names('', { show: 'changed' })).toEqual([])
  expect(await names('sales', { sheet: 'In' })).toEqual([])
  // A filter asks for cells, so a sheet is not named.
  expect((await open.find('out', { show: 'result' })).sheets).toEqual([])
  await open.try([{ ref: { sheet: 'In', row: 3, col: 2 }, value: 11 }])
  expect(await names('', { show: 'changed', sheet: 'Out' })).toEqual(['Out!B1'])
})

test('from one cell to the next that is asked for, both ways and round again', async () => {
  const open = await start(mixed())
  expect(await open.next('In', 'typed')).toEqual({ total: 2, nth: 1, row: 1, col: 2 })
  expect(await open.next('In', 'typed', 1, 2)).toEqual({ total: 2, nth: 2, row: 3, col: 2 })
  expect(await open.next('In', 'typed', 3, 2)).toEqual({ total: 2, nth: 1, row: 1, col: 2 })
  expect(await open.next('In', 'typed', 3, 2, true)).toEqual({ total: 2, nth: 1, row: 1, col: 2 })
  expect(await open.next('In', 'typed', 1, 2, true)).toEqual({ total: 2, nth: 2, row: 3, col: 2 })
  expect(await open.next('Out', 'error')).toEqual({ total: 0 })
})

test('what uses a number directly says whether it goes on from there', async () => {
  const open = await start(mixed())
  const near = async (sheet: string, row: number, col: number) => (await open.near({ sheet, row, col }))!.next.groups.map((g) => [g.address, g.used])
  expect(await near('In', 1, 2)).toEqual([['C3', true]])
  expect(await near('In', 3, 3)).toEqual([['B1', undefined]])
})
