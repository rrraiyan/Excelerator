import { afterEach, expect, test } from 'vitest'
import { type Engine, openEngine } from '../../src/engine/engine'
import { buildGraph } from '../../src/engine/graph'
import { irr } from '../../src/engine/functions'
import { assignTrust, sameValue } from '../../src/engine/trust'
import { readBook } from '../../src/package/read'
import { type CellRef, key, type RawBook, type Value } from '../../src/types'
import { type FixtureExtras, type FixtureSheet, makeXlsx } from '../fixtures/make'

const engines: Engine[] = []
afterEach(() => engines.splice(0).forEach((e) => e.close()))

async function open(sheets: FixtureSheet[], opts?: Parameters<typeof openEngine>[2], extras?: FixtureExtras): Promise<{ book: RawBook; engine: Engine }> {
  const bytes = makeXlsx(sheets, extras)
  const result = await readBook(new Blob([bytes]))
  if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
  const engine = await openEngine(bytes, result.book, opts)
  engines.push(engine)
  return { book: result.book, engine }
}
const one = (cells: FixtureSheet['cells'], opts?: Parameters<typeof openEngine>[2]) => open([{ name: 'S', cells }], opts)
const ref = (address: string, sheet = 'S'): CellRef => ({ sheet, col: address.charCodeAt(0) - 64, row: Number(address.slice(1)) })
const trustIn = ({ book, engine }: { book: RawBook; engine: Engine }) => {
  const trust = assignTrust(book, engine)
  return (address: string) => trust.get(key(ref(address)))
}
const names = (cells: CellRef[]) => cells.map((c) => String.fromCharCode(64 + c.col) + c.row).sort()

test('compares values the way the plan says', () => {
  expect(sameValue(1e9, 1e9 + 1)).toBe(true)
  expect(sameValue(0, 1e-6)).toBe(false)
  const different: [Value, Value][] = [['1', 1], [true, 1], ['a', 'A'], [null, ''], [null, 0], [{ error: '#N/A' }, '#N/A'], [{ error: '#N/A' }, { error: '#REF!' }]]
  for (const [a, b] of different) expect(sameValue(a, b)).toBe(false)
  for (const v of ['a', '', true, null, { error: '#N/A' }]) expect(sameValue(v, v !== null && typeof v === 'object' ? { ...v } : v)).toBe(true)
})

test('marks each formula by how it compares with the stored result', async () => {
  const at = trustIn(await one({
    A1: { value: 2 },
    B1: { formula: 'A1*2', value: 4 },
    B2: { formula: 'A1*3', value: 777 },
    B3: { formula: 'A1*4' },
    B4: { formula: '1/0', value: { error: '#DIV/0!' } },
    B5: { formula: '"#DIV/0!"', value: { error: '#DIV/0!' } },
  }))
  expect(['A1', 'B1', 'B2', 'B3', 'B4', 'B5'].map(at)).toEqual([undefined, 'matched', 'mismatch', 'nostored', 'matched', 'mismatch'])
})

test('random reaches through other cells, names and today', async () => {
  const at = trustIn(await open([{ name: 'S', cells: { A1: { formula: 'RAND()', value: 0.5 }, A2: { formula: 'A1+1', value: 1.5 }, A3: { formula: 'SUM(A1:A2)', value: 2 }, B1: { formula: 'TODAY()', value: 45000 }, B2: { formula: 'Dice*2', value: 1 }, C1: { formula: '1+1', value: 2 } } }], undefined, { book: '<definedNames><definedName name="Dice">RAND()</definedName></definedNames>' }))
  expect(['A1', 'A2', 'A3', 'B1', 'B2', 'C1'].map(at)).toEqual(['random', 'random', 'random', 'random', 'random', 'matched'])
})

test('a result the engine cannot calculate as Excel does is a mismatch', async () => {
  // Excel leaves text alone here. The engine fails when the text holds a digit.
  const { book, engine } = await one({ A1: { value: 'in 5 years' }, A2: { formula: 'IFERROR(TEXT(A1,"0.0"),"n/a")', value: 'in 5 years' } })
  expect(engine.get(ref('A2'))).toBe('n/a')
  expect(trustIn({ book, engine })('A2')).toBe('mismatch')
})

test('an unknown function is a mismatch even when its value agrees', async () => {
  const at = trustIn(await one({ A1: { value: 1 }, B1: { formula: 'IF(A1>5,NOSUCHFN(A1),1)', value: 1 }, B2: { formula: '_xlfn.IFNA(A1,0)', value: 1 }, B3: { formula: '"NOSUCHFN("&A1', value: 'NOSUCHFN(1' } }))
  expect(['B1', 'B2', 'B3'].map(at)).toEqual(['mismatch', 'matched', 'matched'])
})

test('a workbook with no stored results says so everywhere', async () => {
  const { book, engine } = await one({ A1: { value: 1 }, A2: { formula: 'A1+1' }, A3: { formula: 'A2+1' } })
  expect([...assignTrust(book, engine).values()]).toEqual(['nostored', 'nostored'])
})

test('without calculation it shows stored results, unchecked, and takes no changes', async () => {
  const { book, engine } = await one({ A1: { value: 1 }, A2: { formula: 'A1+1', value: 777 } }, { calculate: false })
  expect(engine).toMatchObject({ level: 'look-only', calculated: false, lookOnlyReason: expect.stringMatching(/\.$/) })
  expect([engine.get(ref('A1')), engine.get(ref('A2')), engine.get(ref('Z9'))]).toEqual([1, 777, null])
  expect([...assignTrust(book, engine).values()]).toEqual(['unchecked'])
  expect(() => engine.set([{ ref: ref('A1'), value: 2 }])).toThrow()
})

test('a result without a stored value has none even when nothing was calculated', async () => {
  const { book, engine } = await one({ A1: { value: 1 }, A2: { formula: 'A1+1' }, A3: { formula: 'A1+2', value: 3 } }, { calculate: false })
  expect([...assignTrust(book, engine).values()]).toEqual(['nostored', 'unchecked'])
})

test('stored results are explained by time or memory, also after a worker stopped', async () => {
  const { engine } = await one({ A1: { formula: '1+1', value: 2 } }, { calculate: false })
  expect(engine.lookOnlyReason).toBe('This workbook needs too much time or memory to calculate here, so you see the results stored in the file and cannot try changes.')
})

test('a normal workbook opens in full and reads typed values, dates and errors', async () => {
  const { engine } = await one({ A1: { value: 'বাংলা' }, A2: { value: true }, A3: { value: { error: '#N/A' } }, A4: { value: '#N/A' }, A5: { formula: 'DATE(2024,1,2)', value: 45293 } })
  expect(engine).toMatchObject({ level: 'full', calculated: true })
  expect(engine.lookOnlyReason).toBeUndefined()
  expect(['A1', 'A2', 'A3', 'A4', 'A5', 'B9'].map((a) => engine.get(ref(a)))).toEqual(['বাংলা', true, { error: '#N/A' }, '#N/A', 45293, null])
})

test('reset returns every value to its starting point, in full and in look-only mode', async () => {
  const cells: FixtureSheet['cells'] = { A1: { value: 5 }, A2: { value: 7 }, B1: { formula: 'A1*2', value: 10 }, B2: { formula: 'B1+A2', value: 17 }, C1: { formula: 'DATE(2024,1,A1)', value: 45296 } }
  for (const extras of [{}, { parts: { 'xl/vbaProject.bin': 'x' } }]) {
    const { engine } = await open([{ name: 'S', cells }], undefined, extras)
    engine.set([{ ref: ref('A1'), value: 6 }, { ref: ref('A2'), value: 1 }])
    engine.calculate()
    expect(['A1', 'B1', 'B2', 'C1'].map((a) => engine.get(ref(a)))).toEqual([6, 12, 13, 45297])
    engine.reset()
    expect(['A1', 'A2', 'B1', 'B2', 'C1'].map((a) => engine.get(ref(a)))).toEqual([5, 7, 10, 17, 45296])
    expect(engine.affected([]).cells).toEqual([])
  }
})

test('macro workbooks are look-only, whether or not the engine could save them', async () => {
  const { engine } = await open([{ name: 'S', cells: { A1: { value: 1 } } }], undefined, { parts: { 'xl/vbaProject.bin': 'x' } })
  // Nothing about saving, which does not exist yet.
  expect(engine).toMatchObject({ level: 'look-only', calculated: true, lookOnlyReason: 'This workbook contains macros. They were not run.' })
  expect(() => engine.toBytes()).toThrow()
})

test('a workbook the engine cannot save back is look-only', async () => {
  const { engine } = await open([{ name: 'S', cells: { A1: { value: 1 }, A2: { formula: 'A1+1', value: 2 } } }], undefined, { parts: { '[trash]/0000.dat': 'x' } })
  expect(engine).toMatchObject({ level: 'look-only', calculated: true })
  expect(engine.lookOnlyReason).toBeUndefined()
  expect(engine.get(ref('A2'))).toBe(2)
})

test('a workbook with hundreds of thousands of formulas can still be changed and saved', async () => {
  const rows = Array.from({ length: 1000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>1</v></c>${`<c><f>$A${i + 1}+1</f><v>2</v></c>`.repeat(260)}</row>`).join('')
  const { engine } = await open([{ name: 'S', xml: `<sheetData>${rows}</sheetData>` }])
  expect(engine).toMatchObject({ level: 'full', calculated: true })
}, 30_000)

test('a workbook too large for the engine becomes big instead of being refused', async () => {
  const long = '+0'.repeat(400)
  const rows = Array.from({ length: 24_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><f>${i}${long}</f><v>${i}</v></c></row>`).join('')
  const { book, engine } = await open([{ name: 'S', xml: `<sheetData>${rows}</sheetData>` }])
  expect(engine).toMatchObject({ level: 'big', calculated: false })
  expect(engine.get(ref('A9'))).toBe(8)
  expect(assignTrust(book, engine).get(key(ref('A9')))).toBe('unchecked')
}, 30_000)

// What a change reaches

test('finds every cell that depends on a change', async () => {
  const cells: NonNullable<FixtureSheet['cells']> = { A1: { value: 1 }, C1: { formula: 'B1+1', value: 2 }, C2: { formula: 'C1+1', value: 3 }, C3: { formula: 'SUM(C1:C2)', value: 5 }, C4: { formula: 'C3+1', value: 6 }, D1: { formula: '5+5', value: 10 } }
  for (let i = 1; i <= 999; i++) cells[`B${i}`] = { formula: 'A$1*1', value: 1 }
  const { engine } = await one(cells)
  engine.set([{ ref: ref('A1'), value: 2 }])
  engine.calculate()
  const { cells: found, complete } = engine.affected([ref('A1')])
  expect(complete).toBe(true)
  expect(found).toHaveLength(999 + 4)
  expect(names(found)).toEqual(expect.arrayContaining(['B999', 'C1', 'C2', 'C3', 'C4']))
  expect(names(found)).not.toContain('D1')
})

test('a change that leaves a value the same still counts its dependents', async () => {
  const { engine } = await one({ A1: { value: 1 }, B1: { formula: 'IF(A1>5,1,0)', value: 0 }, B2: { formula: 'B1+1', value: 1 } })
  engine.set([{ ref: ref('A1'), value: 2 }])
  engine.calculate()
  expect(names(engine.affected([ref('A1')]).cells)).toEqual(['B1', 'B2'])
})

test('follows names, tables, whole columns, other sheets and array results', async () => {
  const { engine } = await open([
    { name: 'S', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>Rate*2</f><v>2</v></c><c r="C1"><f>SUM(A:A)</f><v>3</v></c><c r="D1"><f t="array" ref="D1:D2">A1:A2*2</f><v>2</v></c><c r="E1"><f>D2+1</f><v>5</v></c></row><row r="2"><c r="A2"><v>2</v></c><c r="D2"><v>4</v></c></row></sheetData>' },
    { name: "Bob's", cells: { A1: { formula: 'S!B1+1', value: 3 } } },
  ], undefined, { book: '<definedNames><definedName name="Rate">S!$A$1</definedName></definedNames>' })
  engine.set([{ ref: ref('A1'), value: 9 }])
  engine.calculate()
  const found = engine.affected([ref('A1')]).cells
  expect(names(found.filter((c) => c.sheet === 'S'))).toEqual(['B1', 'C1', 'D1', 'D2', 'E1'])
  expect(found.filter((c) => c.sheet === "Bob's")).toEqual([ref('A1', "Bob's")])
})

test('counts cells whose references are worked out while calculating, and what depends on them', async () => {
  const { engine } = await open([{ name: 'S', cells: { A1: { value: 5 }, B1: { formula: 'INDIRECT("A"&1)*4', value: 20 }, B2: { formula: 'B1+1', value: 21 }, C1: { formula: 'OFFSET(A9,-8,0)+1', value: 6 }, C2: { formula: 'C1+1', value: 7 }, D1: { formula: 'SUM(Moving)', value: 5 }, E1: { formula: 'SUM(A1:INDEX(A1:A3,2))', value: 5 }, F1: { value: 3 }, F2: { formula: 'F1', value: 3 } } }], undefined, { book: '<definedNames><definedName name="Moving">OFFSET(S!$A$9,-8,0)</definedName></definedNames>' })
  engine.set([{ ref: ref('A1'), value: 6 }])
  engine.calculate()
  expect(names(engine.affected([ref('A1')]).cells)).toEqual(['B1', 'B2', 'C1', 'C2', 'D1', 'E1'])
})

test('says when it cannot be sure it found everything', async () => {
  const { engine } = await one({ A1: { value: 1 }, B1: { formula: 'A1', value: 1 }, D3: { formula: 'A1', value: 1 }, F9: { formula: 'A1', value: 1 } }, { maxChanges: 1 })
  engine.set([{ ref: ref('A1'), value: 2 }])
  engine.calculate()
  expect(engine.affected([ref('A1')])).toMatchObject({ complete: false, cells: expect.any(Array) })
})

test('a stale result is found even when it does not move', async () => {
  const flows = Object.fromEntries([-1000, -750, -900, 10, 310, 310].map((value, i) => [`A${i + 1}`, { value }]))
  const { engine } = await one({ ...flows, B1: { formula: 'IFERROR(IRR(S!A1:S!A6),"n/a")', value: -0.3427 } })
  engine.set([{ ref: ref('A5'), value: 200 }])
  engine.calculate()
  expect(names(engine.affected([ref('A5')]).cells)).toEqual(['B1'])
})

test('every cell of a random or unknown array formula counts', async () => {
  const array = (formula: string) => `<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="D1"><f t="array" ref="D1:D2">${formula}</f><v>1</v></c><c r="F1"><f>IF(D2&lt;9,1,2)</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c><c r="D2"><v>2</v></c></row></sheetData>`
  const random = trustIn(await open([{ name: 'S', xml: array('INT(RAND()+A1:A2)') }]))
  expect(['D1', 'D2', 'F1'].map(random)).toEqual(['random', 'random', 'random'])
  const unknown = trustIn(await open([{ name: 'S', xml: array('IF(A1:A2&gt;5,NOSUCHFN(1),A1:A2)') }]))
  expect(['D1', 'D2'].map(unknown)).toEqual(['mismatch', 'mismatch'])
})

test('random reaches through INDIRECT and OFFSET', async () => {
  const at = trustIn(await one({ A1: { formula: 'RAND()', value: 0.5 }, B1: { formula: 'INT(INDIRECT("A"&1))', value: 0 }, B2: { formula: 'B1+1', value: 1 }, C1: { formula: 'INT(OFFSET(A3,-2,0))', value: 0 } }))
  expect(['B1', 'B2', 'C1'].map(at)).toEqual(['random', 'random', 'random'])
})

test('only typed cells can be changed, and typed errors come back after a reset', async () => {
  const xml = '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>A1+1</f><v>2</v></c><c r="C1" t="e"><v>#N/A</v></c><c r="D1"><f t="array" ref="D1:D2">A1*{1;2}</f><v>1</v></c><c r="E1"><f>ISNA(C1)</f></c></row><row r="2"><c r="D2"><v>2</v></c></row></sheetData>'
  for (const extras of [{}, { parts: { 'xl/vbaProject.bin': 'x' } }]) {
    const { engine } = await open([{ name: 'S', xml }], undefined, extras)
    for (const cell of ['B1', 'D1', 'D2']) expect(() => engine.set([{ ref: ref('A1'), value: 7 }, { ref: ref(cell), value: 50 }])).toThrow()
    engine.set([{ ref: ref('C1'), value: 5 }, { ref: ref('G9'), value: 3 }])
    engine.calculate()
    expect([engine.get(ref('E1')), engine.get(ref('A1')), engine.get(ref('G9'))]).toEqual([false, 1, 3])
    engine.reset()
    expect([engine.get(ref('C1')), engine.get(ref('E1')), engine.get(ref('G9'))]).toEqual([{ error: '#N/A' }, true, null])
  }
})

test('follows long running totals quickly, from either end', async () => {
  const count = 40_000
  const rows = Array.from({ length: count }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}">${i ? `<f>A${i}+1</f>` : ''}<v>1</v></c><c r="B${i + 1}"><f>SUM(A$1:A${i + 1})</f><v>1</v></c></row>`).join('')
  const result = await readBook(new Blob([makeXlsx([{ name: 'S', xml: `<sheetData>${rows}</sheetData>` }])]))
  if (!result.ok) throw new Error('refused')
  const graph = buildGraph(result.book)
  const started = performance.now()
  expect(graph.downstream([ref('A1')])).toHaveLength(2 * count - 1)
  expect(graph.downstream([{ sheet: 'S', row: count / 2, col: 1 }])).toHaveLength(count + 1)
  expect(performance.now() - started).toBeLessThan(1500)
}, 60_000)

test('a named function used twice is not unknown, and closing twice is harmless', async () => {
  const { book, engine } = await open([{ name: 'S', cells: { A1: { value: 1 }, B1: { formula: 'Inc(A1)+Inc(A1)', value: 4 } } }], undefined, { book: '<definedNames><definedName name="Inc">_xlfn.LAMBDA(_xlpm.x,_xlpm.x+1)</definedName></definedNames>' })
  expect(trustIn({ book, engine })('B1')).toBe('matched')
  engine.close()
  expect(() => engine.close()).not.toThrow()
})

test('stretched and calculated ranges are followed even when the result does not move', async () => {
  const cells: FixtureSheet['cells'] = { A1: { value: 1 }, A2: { value: 1 }, A3: { value: 1 }, B1: { value: 10 }, B3: { value: 30 }, C3: { value: 900 }, D1: { value: 1 }, F1: { formula: 'MIN(5,SUMIF(A1:A3,">0",B1))', value: 5 }, G1: { formula: 'MAX(INDEX(A1:A3,D1):C3)', value: 900 } }
  const { engine } = await one(cells)
  engine.set([{ ref: ref('B3'), value: 31 }])
  engine.calculate()
  expect(names(engine.affected([ref('B3')]).cells)).toEqual(['F1', 'G1'])
  const at = trustIn(await one({ ...cells, B3: { formula: 'RAND()', value: 0.5 } }))
  expect(['F1', 'G1'].map(at)).toEqual(['random', 'random'])
})

test('database functions and spilled results are never left out', async () => {
  const xml = '<sheetData><row r="1"><c r="A1" t="str"><v>x</v></c><c r="B1" t="str"><v>y</v></c><c r="D1"><f t="array" ref="D1:D2">A2:A3*1</f><v>1</v></c><c r="E1" t="str"><v>z</v></c><c r="H1"><f>MIN(5,DSUM(A1:B3,"y",E1:E2))</f><v>5</v></c><c r="I1"><f>IF(A2&gt;5,SUM(_xlfn.ANCHORARRAY(D1)),0)</f><v>0</v></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>10</v></c><c r="C2"><v>1</v></c><c r="D2"><v>777</v></c><c r="E2" t="b"><f>C2&gt;0</f><v>1</v></c></row><row r="3"><c r="A3"><v>2</v></c><c r="B3"><v>20</v></c><c r="C3"><v>1</v></c></row></sheetData>'
  const { engine } = await open([{ name: 'S', xml }])
  engine.set([{ ref: ref('C3'), value: -1 }])
  engine.calculate()
  expect(names(engine.affected([ref('C3')]).cells)).toContain('H1')
  expect(names(engine.graph.downstream([ref('D2')]))).toContain('I1')
})

test('finds the internal rate of return where real Excel does, also for heavy losses', async () => {
  // Made-up cash flows; every expected value was calculated by Excel.
  const cases: [number[], number][] = [
    [[-1000, -298.26, -348.16, 31.16, 33.85, 22.15, 3.91, 38.37], -0.4161496411543065],
    [[-1000, 9.39, 1.73, 5.22, 10.42, 3.67, 2.3], -0.5686567997485226],
    [[-1000, -14.01, -411.68, 84.77, 75.64, 96.03], -0.39633981558220877],
    [[-1000, 6718.43, 8165.1, 4567.62], 6.83497235060938],
    [[-1000, 200, 300, 400, 250, 150], 0.0976596738063993],
  ]
  const cells: FixtureSheet['cells'] = {}
  cases.forEach(([flows, irr], r) => {
    flows.forEach((value, c) => (cells[`${'ABCDEFGH'[c]}${r + 1}`] = { value }))
    cells[`J${r + 1}`] = { formula: `IRR(A${r + 1}:H${r + 1})`, value: irr }
  })
  // Only where nothing is saved: the engine empties the results of functions it was given when it saves.
  const opened = await open([{ name: 'S', cells }], undefined, { parts: { 'xl/vbaProject.bin': 'x' } })
  cases.forEach(([, irr], r) => expect(opened.engine.get(ref(`J${r + 1}`))).toBeCloseTo(irr, 6))
  opened.engine.set([{ ref: ref('A5'), value: 1000 }])
  opened.engine.calculate()
  expect(opened.engine.get(ref('J5'))).toEqual({ error: '#NUM!' })
})

test('a newer function written without its mark is not called matched, because Excel turns it into #NAME?', async () => {
  const at = trustIn(await one({ A1: { value: 2 }, B1: { value: 5 }, C1: { formula: 'XLOOKUP(2,A1:A1,B1:B1)', value: 5 }, D1: { formula: '_xlfn.XLOOKUP(2,A1:A1,B1:B1)', value: 5 }, E1: { formula: 'SUM(A1:B1)', value: 7 }, F1: { formula: 'C1+1', value: 6 } }))
  expect(['C1', 'D1', 'E1', 'F1'].map(at)).toEqual(['mismatch', 'matched', 'matched', 'mismatch'])
})

test('a saved copy keeps its rates of return and everything that reads them', async () => {
  const flows = Object.fromEntries([-1000, 200, 300, 400, 250, 150].map((value, i) => [`A${i + 1}`, { value }]))
  const { engine } = await one({ ...flows, B1: { formula: 'IRR(A1:A6)', value: 0.0976596738063993 }, B2: { formula: 'B1*2', value: 0.1953193476127986 } })
  expect(engine.level).toBe('full')
  engine.set([{ ref: ref('A2'), value: 210 }])
  engine.calculate()
  const saved = await readBook(new Blob([engine.toBytes() as Uint8Array<ArrayBuffer>]))
  const cells = saved.ok ? saved.book.sheets[0]!.cells.filter((c) => c.formula) : []
  expect(cells.map((c) => typeof c.value)).toEqual(['number', 'number'])
})

test('rates of return: errors count, and leading zeros do not invent a rate', () => {
  for (const code of ['#CALC!', '#SPILL!', '#CIRC!', '#N/A', '#DIV/0!', '#NAME?']) expect(irr([[-1000, 1200, code]])).toEqual({ kind: 'error', code })
  const zeros = (n: number) => Array<number>(n).fill(0)
  expect(irr([[...zeros(60), 1000, -3000, 2500]])).toEqual({ kind: 'error', code: '#NUM!' })
  expect(irr([[...zeros(360), -1000, 50, 5]])).toBeCloseTo(-0.9, 9)
  expect(irr([[-1000, 'text', null, 1200]])).toBeCloseTo(0.2, 9)
})

test('a LOOKUP that reads past its result range is a mismatch, because the engine gives 0 there', async () => {
  const list = Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap((n) => [[`E${n}`, { value: n }], [`A${n}`, { value: n * 10 }]]))
  const at = trustIn(await one({ ...list, D1: { value: 2 }, H1: { formula: 'LOOKUP(D1,E1:E6,A1:A2)', value: 20 }, H2: { formula: 'LOOKUP(D1,E1:E6,A1:A6)', value: 20 }, H3: { formula: 'LOOKUP(D1,{0,2,9},{"a","b","c"})', value: 'b' } }))
  expect(['H1', 'H2', 'H3'].map(at)).toEqual(['mismatch', 'matched', 'matched'])
})

async function graphOf(sheets: FixtureSheet[], extras?: FixtureExtras) {
  const result = await readBook(new Blob([makeXlsx(sheets, extras)]))
  if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
  return buildGraph(result.book)
}

test('knows which cells a formula or what-if table reads directly', async () => {
  // Ranges that start early and end late, ranges nested in them, and two ranges wider than 64 columns.
  const cells: FixtureSheet['cells'] = { A20: { formula: 'B2' }, A21: { formula: 'SUM(C3:C9)' }, A22: { formula: 'SUM(C4:C5)' }, A23: { formula: 'SUM(C12:D13)' }, A24: { formula: 'SUM(A30:BZ31)' }, A25: { formula: 'SUM(B33:CA33)' }, A26: { formula: 'SUM(F:F)' } }
  const graph = await graphOf([{ name: 'S', cells }, { name: 'T', cells: { A1: { formula: 'S!H8' } } }])
  const read = (address: string, sheet = 'S') => graph.isRead(ref(address, sheet))
  expect(['B2', 'C3', 'C6', 'C9', 'C12', 'D13', 'A30', 'Z31', 'B33', 'E33', 'F900', 'H8'].filter((a) => !read(a))).toEqual([])
  expect(['B3', 'C2', 'C10', 'C11', 'C14', 'E12', 'A32', 'A33', 'H9', 'A20'].filter((a) => read(a))).toEqual([])
  expect([read('B2', 'T'), read('B2', 'Gone')]).toEqual([false, false])
  const table = await graphOf([{ name: 'S', xml: '<sheetData><row r="2"><c r="B2"><f t="dataTable" ref="B2:C3" dt2D="1" r1="F1" r2="F2"/><v>1</v></c></row></sheetData>' }])
  expect(['A1', 'B1', 'A3', 'B2'].map((a) => table.isRead(ref(a)))).toEqual([true, true, true, false])
})
