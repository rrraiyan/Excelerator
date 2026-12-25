import { expect, test } from 'vitest'
import { buildMap, buildTour, profileLists, suggestResults } from '../../src/analysis/structure'
import { buildGraph } from '../../src/engine/graph'
import { readBook } from '../../src/package/read'
import type { RawBook, RawSheet } from '../../src/types'
import { type FixtureCell, type FixtureExtras, type FixtureSheet, makeXlsx, rel, rels, MAIN } from '../fixtures/make'

type Cells = Record<string, FixtureCell>

async function open(sheets: FixtureSheet[], extras?: FixtureExtras, maxCells?: number): Promise<RawBook> {
  const result = await readBook(new Blob([makeXlsx(sheets, extras)]), maxCells === undefined ? {} : { maxCells })
  if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
  return result.book
}

const v = (value: FixtureCell['value']): FixtureCell => ({ value })
const f = (formula: string, value: FixtureCell['value'] = 1): FixtureCell => ({ formula, value })
/** Rows of typed values from A`from` on. A null leaves the cell empty. */
function grid(rows: (string | number | null | FixtureCell)[][], from = 1): Cells {
  const cells: Cells = {}
  rows.forEach((row, r) => row.forEach((value, c) => value !== null && (cells[`${'ABCDEFGH'[c]}${r + from}`] = typeof value === 'object' ? value : { value })))
  return cells
}

const columns = (book: RawBook) => Object.fromEntries(buildMap(book).sheets.map((s) => [s.name, s.column]))
const kinds = (book: RawBook) => buildTour(book).map((s) => `${s.sheet}:${s.kind}`)

// Map and tour

test('three sheets in a chain get columns 0, 1 and 2, and data flows left to right', async () => {
  const book = await open([
    { name: 'Report', cells: { A1: f('Work!A1+Work!A2'), A2: f('Work!A1') } },
    { name: 'Work', cells: { A1: f('Data!A1'), A2: v(2) } },
    { name: 'Data', cells: { A1: v(5) } },
    { name: 'Notes', cells: { A1: v('Read me') }, state: 'hidden' },
  ])
  expect(columns(book)).toEqual({ Report: 2, Work: 1, Data: 0, Notes: 0 })
  expect(buildMap(book).links).toEqual([{ from: 'Work', to: 'Report', count: 2 }, { from: 'Data', to: 'Work', count: 1 }])
  expect(buildMap(book).sheets.map((s) => [s.typed, s.formulas, s.hidden])).toEqual([[0, 2, false], [1, 1, false], [1, 0, false], [0, 0, true]])
  expect(kinds(book)).toEqual(['Report:result', 'Data:input', 'Work:working', 'Notes:alone'])
})

test('sheets that feed each other share a column and are judged as one', async () => {
  const pair = await open([{ name: 'One', cells: { A1: f('Two!B1'), A2: v(1) } }, { name: 'Two', cells: { A1: f('One!A2'), B1: v(1) } }])
  expect(columns(pair)).toEqual({ One: 0, Two: 0 })
  expect(kinds(pair)).toEqual(['One:result', 'Two:result'])
  const ring = await open([
    { name: 'End', cells: { A1: f('Ring1!A1') } },
    { name: 'Ring1', cells: { A1: f('Ring2!A1') } },
    { name: 'Ring2', cells: { A1: f('Ring3!A1') } },
    { name: 'Ring3', cells: { A1: f('Ring1!A1+Start!A1') } },
    { name: 'Start', cells: { A1: v(1) } },
  ])
  expect(columns(ring)).toEqual({ End: 2, Ring1: 1, Ring2: 1, Ring3: 1, Start: 0 })
  expect(kinds(ring)).toEqual(['End:result', 'Start:input', 'Ring1:working', 'Ring2:working', 'Ring3:working'])
})

test('results come highest column first, inputs the most read first, working sheets lowest first', async () => {
  const book = await open([
    { name: 'Small', cells: { A1: f('Little!A1') } },
    { name: 'Deep', cells: { A1: f('Second!A1') } },
    { name: 'Second', cells: { A1: f('First!A1') } },
    { name: 'First', cells: { A1: f('Big!A1'), A2: f('Big!A1'), A3: f('Big!A1') } },
    { name: 'Little', cells: { A1: v(1) } },
    { name: 'Big', cells: { A1: v(1) } },
  ])
  expect(kinds(book)).toEqual(['Deep:result', 'Small:result', 'Big:input', 'Little:input', 'First:working', 'Second:working'])
})

test('links go to the right one of similar and Bangla names', async () => {
  const book = await open([
    { name: 'খরচ', cells: { A1: v(1) } },
    { name: 'খরচা', cells: { A1: v(1) } },
    { name: 'Plan 1', cells: { A1: f("'খরচা'!A1") } },
    { name: 'Plan l', cells: { A1: f("'খরচ'!A1") } },
  ])
  expect(buildMap(book).links).toEqual([{ from: 'খরচা', to: 'Plan 1', count: 1 }, { from: 'খরচ', to: 'Plan l', count: 1 }])
})

test('a chain of 3,000 sheets does not overflow the stack', () => {
  const sheets = Array.from({ length: 3000 }, (_, i): RawSheet => ({ name: `S${i}`, path: '', hidden: false, cells: [], merges: [], dataTables: [], tables: [], rowCount: 0, colCount: 0, columns: [], sheetLinks: i < 2999 ? [{ to: `S${i + 1}`, count: 1 }] : [] }))
  const book: RawBook = { big: false, cellCount: 0, sheets, names: [], externalLinks: [], otherRefs: [], rulesPick: false, hasMacros: false, date1904: false, fingerprint: '' }
  expect(columns(book).S0).toBe(2999)
  expect(kinds(book)).toHaveLength(3000)
})

test('a title is the only text of the first filled row, near the top', async () => {
  const title = async (cells: Cells) => buildMap(await open([{ name: 'S', cells }])).sheets[0]!.title
  expect(await title({ B2: v('Sales  summary'), A4: v(1) })).toBe('Sales summary')
  expect(await title({ A5: v('x'.repeat(120)) })).toBe('x'.repeat(120))
  expect(await title({ A1: v(''), A2: v('Under an empty text') })).toBe('Under an empty text')
  expect(await title({ A1: v('Name'), B1: v('Cost'), A2: v('Not this') })).toBeNull()
  expect(await title({ A1: v(2027), A2: v('Not this') })).toBeNull()
  expect(await title({ A1: v('—'), A2: v('Not this') })).toBeNull()
  expect(await title({ A1: v('x'.repeat(121)) })).toBeNull()
  expect(await title({ A6: v('Too low') })).toBeNull()
  expect(await title({ A1: { formula: 'B9' }, A2: v('Not this') })).toBeNull()
})

test('a big book counts from its columns and links', async () => {
  const rows = grid(Array.from({ length: 80 }, (_, i) => [i + 1, { formula: `A${i + 1}*2`, value: 2 }, 'text']))
  const book = await open([{ name: 'Data', cells: rows }, { name: 'Sum', cells: { A1: f('SUM(Data!A:A)') } }], undefined, 100)
  expect(book.big).toBe(true)
  expect(buildMap(book).sheets.map((s) => [s.typed, s.formulas, s.column])).toEqual([[80, 80, 0], [0, 1, 1]])
  expect(buildMap(book).links).toEqual([{ from: 'Data', to: 'Sum', count: 1 }])
})

// Suggested results

const results = (book: RawBook) => suggestResults(book, buildGraph(book)).map((r) => `${r.sheet}!${'ABCDEFGH'[r.col - 1]}${r.row}`)

test('suggests the labelled results that nothing reads, one a row', async () => {
  const book = await open([
    { name: 'Data', cells: { A1: v('Sales'), B1: v(10), C1: f('B1*2', 20) } },
    {
      name: 'Summary',
      cells: {
        A1: v('Total'), B1: f('Data!B1', 10), C1: f('Data!B1*3', 30),
        A2: v('Step'), B2: f('Data!B1+1', 11),
        A3: v('Twice'), B3: f('B2*2', 22),
        A4: v('Word'), B4: f('"a"&"b"', 'ab'),
        E9: f('Data!B1*9', 90),
        A11: v('Last'), B11: f('Data!B1*5', 50),
      },
    },
  ])
  expect(results(book)).toEqual(['Summary!B1', 'Summary!B3', 'Summary!B11'])
  expect(suggestResults(book)).toEqual([])
})

test('suggests at most six, and leaves out the columns of a list', async () => {
  const list = (count: number) => Object.assign({}, ...Array.from({ length: count }, (_, i) => ({ [`A${i + 1}`]: v(`Item ${i}`), [`B${i + 1}`]: f('Data!$A$1*2', i) })))
  const sheets = (count: number): FixtureSheet[] => [{ name: 'Data', cells: { A1: v(1) } }, { name: 'Out', cells: list(count) }]
  expect(results(await open(sheets(12)))).toEqual(['Out!B1', 'Out!B2', 'Out!B3', 'Out!B4', 'Out!B5', 'Out!B6'])
  expect(results(await open(sheets(13)))).toEqual([])
  const spilled = `<sheetData>${Array.from({ length: 13 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>Item ${i}</t></is></c><c r="B${i + 1}">${i ? '' : '<f t="array" ref="B1:B13">Data!A1:A13*2</f>'}<v>2</v></c></row>`).join('')}</sheetData>`
  expect(results(await open([{ name: 'Data', cells: { A1: v(1) } }, { name: 'Out', xml: spilled }]))).toEqual([])
})

test('without a result sheet it takes sheets that stand alone', async () => {
  const book = await open([{ name: 'Sums', cells: { A1: v('Total'), B1: f('1+1', 2) } }, { name: 'Words', cells: { A1: v('Hello') } }])
  expect(results(book)).toEqual(['Sums!B1'])
})

// Lists

const people = (count: number) =>
  grid([['Name', 'Paid', 'Amount'], ...Array.from({ length: count }, (_, i) => [`P${i}`, i < 40 ? 'Yes' : 'Partial', i + 1])], 3)

test('profiles a list and counts its repeating texts', async () => {
  const [list, ...rest] = profileLists(await open([{ name: 'People', cells: { A1: v('Club members'), ...people(49) } }]))
  expect(rest).toEqual([])
  expect(list).toEqual({ sheet: 'People', ref: 'A3:C52', rows: 49, columns: [{ name: 'Name', blanks: 0, holds: { kind: 'all-different' } }, { name: 'Paid', blanks: 0, counts: [['Yes', 40], ['Partial', 9]] }, { name: 'Amount', blanks: 0, holds: { kind: 'numbers', min: 1, max: 49 } }] })
})

test('counts only up to 12 different texts that repeat', async () => {
  const counts = async (values: (string | number | null)[]) => profileLists(await open([{ name: 'S', cells: grid([['Id', 'Kind', 'Note'], ...values.map((kind, i) => [i + 1, kind, 'n'])]) }]))[0]!.columns[1]!
  const kinds = (different: number) => Array.from({ length: different * 2 }, (_, i) => `K${i % different}`)
  expect((await counts(kinds(12))).counts).toHaveLength(12)
  expect((await counts(kinds(13))).counts).toBeUndefined()
  expect((await counts(['a', 'b', 'c', 'a', 'b'])).counts).toBeUndefined()
  expect((await counts(['a', 'a', 'a', 1, 'a'])).counts).toBeUndefined()
  expect(await counts(['b', 'a', null, '', 'a', 'b', 'c', 'c'])).toEqual({ name: 'Kind', blanks: 2, counts: [['b', 2], ['a', 2], ['c', 2]] })
})

test('a list ends before an empty row and leaves a total out', async () => {
  const rows = [['Item', 'Qty', 'Cost'], ...Array.from({ length: 5 }, (_, i) => [`I${i}`, 1, 2])]
  const ref = async (cells: Cells) => profileLists(await open([{ name: 'S', cells }])).map((l) => `${l.ref} ${l.rows}`)
  expect(await ref({ ...grid(rows), A8: v('Note') })).toEqual(['A1:C6 5'])
  for (const total of ['SUM(C2:C6)', 'SUBTOTAL(9,C2:C6)']) expect(await ref({ ...grid(rows), A7: v('Total'), C7: f(total, 10) })).toEqual(['A1:C6 5'])
  expect(await ref({ ...grid(rows), A7: v('More'), C7: f('C6*2', 4) })).toEqual(['A1:C7 6'])
})

test('says nothing about a sheet that does not clearly hold a list', async () => {
  const lists = async (rows: (string | number | null)[][]) => profileLists(await open([{ name: 'S', cells: grid(rows) }]))
  const five = (row: (string | number | null)[]) => Array.from({ length: 5 }, () => row)
  expect(await lists([['A', 'B', 'C'], ...five(['x', 1, 2])])).toHaveLength(1)
  expect(await lists([['A', 'B'], ...five(['x', 1])])).toEqual([])
  expect(await lists([['A', 'B', 'A'], ...five(['x', 1, 2])])).toEqual([])
  expect(await lists([['A', '2027', '2028'], ...five(['x', 1, 2])])).toEqual([])
  expect(await lists([['A', 2027, 2028], ...five(['x', 1, 2])])).toEqual([])
  expect(await lists([['A', 'B', 'C'], ...five(['x', 1, 2]).slice(1)])).toEqual([])
  // 15 of 25 cells are filled, just the 60% needed, and then 12 of 25.
  const wide = ['A', 'B', 'C', 'D', 'E']
  const short = Array.from({ length: 3 }, () => ['x', 1, null, null, null])
  expect(await lists([wide, ['x', 1, 2, 3, 4], ['x', 1, 2, 3], ...short])).toHaveLength(1)
  expect(await lists([wide, ['x', 1, 2], ['x', 1, 2], ...short])).toEqual([])
})

const table = (name: string, ref: string, columns: string[], extra = '') => ({
  'xl/worksheets/_rels/sheet1.xml.rels': rels(rel('rId1', 'table', '../tables/table1.xml')),
  'xl/tables/table1.xml': `<table xmlns="${MAIN}" id="1" name="${name}" displayName="${name}" ref="${ref}" ${extra}><tableColumns>${columns.map((c, i) => `<tableColumn id="${i + 1}" name="${c}"/>`).join('')}</tableColumns></table>`,
})

test('a table is a list without its header and total rows', async () => {
  const cells = { ...grid([['Who', 'Paid'], ['a', 'Yes'], ['b', 'Yes'], [null, null], ['c', null], ['Total', 3]]), E1: v('Elsewhere') }
  const book = await open([{ name: 'S', cells }], { parts: table('T', 'A1:B6', ['Who', 'Paid'], 'totalsRowCount="1"') })
  expect(profileLists(book)).toEqual([{ sheet: 'S', ref: 'A1:B5', rows: 4, columns: [{ name: 'Who', blanks: 1, holds: { kind: 'all-different' } }, { name: 'Paid', blanks: 2, counts: [['Yes', 2]] }] }])
})

test('a big book runs a plain list to the end of the sheet, without counts or blanks', async () => {
  const sheet = { name: 'People', cells: { A1: v('Club members'), ...people(80), B90: v('later') } }
  const book = await open([sheet], undefined, 100)
  expect(book.big).toBe(true)
  expect(profileLists(book)).toEqual([{ sheet: 'People', ref: 'A3:C90', rows: 87, columns: [{ name: 'Name' }, { name: 'Paid' }, { name: 'Amount' }] }])
})

test('a big book still leaves out a total row it can see', async () => {
  const short = grid([['Item', 'Qty', 'Cost'], ...Array.from({ length: 5 }, (_, i) => [`I${i}`, 1, 2]), ['Total', null, f('SUM(C2:C6)', 10)]])
  const book = await open([{ name: 'S', cells: short }, { name: 'Filler', cells: grid(Array.from({ length: 80 }, () => [1])) }], undefined, 50)
  expect(book.big).toBe(true)
  expect(profileLists(book).map((l) => `${l.ref} ${l.rows}`)).toEqual(['A1:C6 5'])
})

test('a sum that every row has is not a total row', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => [`I${i}`, 1, f(`SUM(B${i + 2}:B${i + 2})`)])
  const [list] = profileLists(await open([{ name: 'S', cells: grid([['Item', 'Qty', 'Total'], ...rows]) }]))
  expect(list).toMatchObject({ ref: 'A1:C7', rows: 6 })
})

test('two headers with a year make a statement, not a list', async () => {
  const lists = async (header: string[]) => profileLists(await open([{ name: 'S', cells: grid([header, ...Array.from({ length: 5 }, () => ['x', 1, 2])]) }]))
  expect(await lists(['Item', 'Year 1 (2027)', 'Year 2 (2028)'])).toEqual([])
  expect(await lists(['Item', 'Budget 1999', '2027'])).toEqual([])
  expect(await lists(['Item', 'Code 12027', '2027'])).toHaveLength(1)
})

test('a row with one filled cell is a section heading, so there is no list', async () => {
  const rows = [['Item', 'Qty', 'Cost'], ['a', 1, 2], ['b', 1, 2], ['Other costs', null, null], ['c', 1, 2], ['d', 1, 2], ['e', 1, 2]]
  expect(profileLists(await open([{ name: 'S', cells: grid(rows) }]))).toEqual([])
})

test('a formula without a stored result is filled, and its column is not counted', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => [i + 1, i < 4 ? 'a' : { formula: 'B2' }, 'n'])
  const [list] = profileLists(await open([{ name: 'S', cells: grid([['Id', 'Kind', 'Note'], ...rows]) }]))
  expect(list!.columns[1]).toEqual({ name: 'Kind', blanks: 0, holds: { kind: 'unknown' } })
})

const listsOf = (book: RawBook) => profileLists(book).map((l) => `${l.ref} ${l.rows}`)

test('headers with an empty stretch between them head separate lists, each with its own end', async () => {
  const rows = (count: number) => Array.from({ length: count }, (_, i) => [`I${i}`, 1, 2])
  const cells = (gap: (string | null)[]) => grid([['Item', 'Qty', 'Year 2027', null, 'Item', 'Qty', 'Year 2028'], ...rows(8).map((row, i) => [...(i < 5 ? row : [null, null, null]), gap[i] ?? null, ...row])])
  expect(listsOf(await open([{ name: 'S', cells: cells([]) }]))).toEqual(['A1:C6 5', 'E1:G9 8'])
  // Something between them, within five rows of the header, keeps them one row of headers, where each name appears twice.
  expect(listsOf(await open([{ name: 'S', cells: cells([null, null, null, null, 'x']) }]))).toEqual([])
})

test('a cell under a merged one is not blank and makes no section heading', async () => {
  const rows = [['Region', 'Item', 'Qty'], ['North', 'a', 1], [null, 'b', 2], [null, null, 3], ['South', 'c', 4], ['South', 'd', 5], ['South', 'e', 6]]
  const book = await open([{ name: 'S', cells: grid(rows) }])
  book.sheets[0]!.merges.push('A2:A4')
  expect(profileLists(book)).toEqual([{ sheet: 'S', ref: 'A1:C7', rows: 6, columns: [{ name: 'Region', blanks: 0, holds: { kind: 'different', count: 2 } }, { name: 'Item', blanks: 1, holds: { kind: 'all-different' } }, { name: 'Qty', blanks: 0, holds: { kind: 'numbers', min: 1, max: 6 } }] }])
})

test('a list ends before the first sum of the cells above it', async () => {
  const rows = Array.from({ length: 5 }, (_, i) => [`I${i}`, 1, f(`SUM($B$2:B${i + 2})`), f(`SUM(B${i + 2}:C${i + 2})`)])
  const more = Array.from({ length: 3 }, () => ['Later', 1, 2, 3])
  const cells = grid([['Item', 'Qty', 'So far', 'Both'], ...rows, ['Total', f('SUM(B2:B6)', 5), null, null], ...more])
  expect(listsOf(await open([{ name: 'S', cells }]))).toEqual(['A1:D6 5'])
})

test('a big book gives blanks only for a list that runs to the last row', async () => {
  const short = { ...grid([['Item', 'Qty', 'Cost'], ...Array.from({ length: 5 }, (_, i) => [`I${i}`, 1, 2])]), A9: v('Note') }
  const book = await open([{ name: 'S', cells: short }, { name: 'Filler', cells: grid(Array.from({ length: 80 }, () => [1])) }], undefined, 50)
  expect(book.big).toBe(true)
  // The list itself lies within the kept rows, so what it holds is known.
  expect(profileLists(book)[0]!.columns).toEqual([{ name: 'Item', holds: { kind: 'all-different' } }, { name: 'Qty', holds: { kind: 'only', value: 1 } }, { name: 'Cost', holds: { kind: 'only', value: 2 } }])
})

test('suggests no dates, years or hidden sheets', async () => {
  const text = (at: string, value: string) => `<c r="${at}" t="inlineStr"><is><t>${value}</t></is></c>`
  const row = (n: number, label: string, style: number, value: number) => `<row r="${n}">${text(`A${n}`, label)}<c r="B${n}" s="${style}"><f>Data!A1+1</f><v>${value}</v></c></row>`
  const styles = { parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>` }, rels: rel('rId9', 'styles', 'styles.xml') }
  const sheets: FixtureSheet[] = [
    { name: 'Data', cells: { A1: v(1) } },
    { name: 'Out', xml: `<sheetData>${row(1, 'Due', 1, 45000)}${row(2, 'Year', 0, 2027)}${row(3, 'Sum', 0, 5)}</sheetData>` },
    { name: 'Old', state: 'hidden', cells: { A1: v('Sum'), B1: f('Data!A1', 1) } },
  ]
  expect(results(await open(sheets, styles))).toEqual(['Out!B3'])
})

test('Bangla digits count in the year rule', async () => {
  const lists = async (header: string[]) => listsOf(await open([{ name: 'S', cells: grid([header, ...Array.from({ length: 5 }, () => ['x', 1, 2])]) }]))
  expect(await lists(['খাত', 'বাজেট ২০২৭', 'বাজেট ২০২৮'])).toEqual([])
  expect(await lists(['খাত', 'বাজেট ২০২৭', 'মোট'])).toHaveLength(1)
})

test('a table column is named by its header cell, not by an out of date stored name', async () => {
  const cells = grid([['Who', 7, null], ['a', 'Yes', 1]])
  const names = async (extra: string) => profileLists(await open([{ name: 'S', cells }], { parts: table('T', 'A1:C2', ['Old1', 'Old2', 'Old3'], extra) }))[0]!.columns.map((c) => c.name)
  expect(await names('')).toEqual(['Who', 'Old2', 'Old3'])
  expect(await names('headerRowCount="0"')).toEqual(['Old1', 'Old2', 'Old3'])
})

test('a sum under a column of formulas is a total', async () => {
  const rows = Array.from({ length: 5 }, (_, i) => [`I${i}`, 1, f(`B${i + 2}*2`, 2)])
  expect(listsOf(await open([{ name: 'S', cells: grid([['Item', 'Qty', 'Cost'], ...rows, ['Total', null, f('SUM(C2:C6)', 10)]]) }]))).toEqual(['A1:C6 5'])
})

test('a big book never counts fewer than no typed numbers', async () => {
  const cells = grid(Array.from({ length: 80 }, () => [f('"a"', 'a')]))
  const book = await open([{ name: 'S', cells }], undefined, 10)
  expect(buildMap(book).sheets[0]!.typed).toBe(0)
})

test('a big book counts typed numbers that share a column with formulas that show text', async () => {
  const cells = grid(Array.from({ length: 80 }, (_, i) => [i < 30 ? i : f('"a"', 'a')]))
  const book = await open([{ name: 'S', cells }], undefined, 10)
  expect(book.big).toBe(true)
  expect(buildMap(book).sheets[0]!).toMatchObject({ typed: 30, formulas: 50 })
})

test('says what a list column holds when its texts are not counted', async () => {
  const holds = async (values: (string | number | null | FixtureCell)[]) =>
    profileLists(await open([{ name: 'S', cells: grid([['Id', 'Kind', 'Note'], ...values.map((kind, i) => [i + 1, kind, 'n'])]) }]))[0]!.columns[1]!.holds
  expect(await holds([1200, 86000, 5000, null, 7000, 9000])).toEqual({ kind: 'numbers', min: 1200, max: 86000 })
  expect(await holds([5, 5, 5, 5, 5, f('2+3', 5)])).toEqual({ kind: 'only', value: 5 })
  expect(await holds(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual({ kind: 'all-different' })
  expect(await holds(['a', ...Array.from({ length: 36 }, (_, i) => `K${i}`), 'a'])).toEqual({ kind: 'different', count: 37 })
  expect(await holds(['a', 'b', 'c', 'a', 'b'])).toEqual({ kind: 'different', count: 3 })
  expect(await holds(['Dhaka', 'Khulna', 'Sylhet', 'Rajshahi', 'Barishal', 'Dhaka'])).toEqual({ kind: 'different', count: 5 })
  expect(await holds(['Late', null, null, null, null, null])).toEqual({ kind: 'only', value: 'Late' })
  expect(await holds(Array.from({ length: 6 }, () => ({ value: true })))).toEqual({ kind: 'only', value: true })
  expect(await holds(Array.from({ length: 6 }, () => ({ value: { error: '#N/A' } })))).toEqual({ kind: 'only', value: { error: '#N/A' } })
  expect(await holds([true, false, true, false, true, false].map((value) => ({ value })))).toEqual({ kind: 'different', count: 2 })
  expect(await holds([true, 'a', true, 'a', true, 'a'].map((value) => ({ value })))).toEqual({ kind: 'other' })
  expect(await holds([1, 'a', 2, 3, 4])).toEqual({ kind: 'other' })
  expect(await holds([1, 2, { formula: 'B2' }, 4, 5])).toEqual({ kind: 'unknown' })
  expect(await holds([null, null, null, null, null, null])).toEqual({ kind: 'nothing' })
})

test('a column of numbers carries its own format', async () => {
  const text = (at: string, value: string) => `<c r="${at}" t="inlineStr"><is><t>${value}</t></is></c>`
  const rows = Array.from({ length: 6 }, (_, i) => `<row r="${i + 2}">${text(`A${i + 2}`, `I${i}`)}<c r="B${i + 2}" s="1"><v>${45000 + i}</v></c><c r="C${i + 2}"><v>1</v></c></row>`)
  const styles = { parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>` }, rels: rel('rId9', 'styles', 'styles.xml') }
  const header = `<row r="1">${text('A1', 'Item')}${text('B1', 'Due')}${text('C1', 'Qty')}</row>`
  const [list] = profileLists(await open([{ name: 'S', xml: `<sheetData>${header}${rows.join('')}</sheetData>` }], styles))
  expect(list!.columns[1]!.holds).toEqual({ kind: 'numbers', min: 45000, max: 45005, minFmt: 'm/d/yyyy', maxFmt: 'm/d/yyyy' })
})

test('a big book never gives fewer than no blanks', async () => {
  // The long formula uses up the room for formula text inside the header row, so the header beside it is not kept.
  const cells = { ...grid([[null, 'Paid'], ['a', 'Yes'], ['b', 'No']], 2), A2: f('"W"&"ho"', 'Who') }
  const result = await readBook(new Blob([makeXlsx([{ name: 'S', cells }], { parts: table('T', 'A2:B4', ['Who', 'Paid']) })]), { maxText: 1 })
  if (!result.ok) throw new Error('refused')
  expect(profileLists(result.book)[0]!.columns).toEqual([{ name: 'Who', blanks: 0 }, { name: 'Paid', blanks: 0 }])
})

test('a heading merged across its own row is still a section heading', async () => {
  const rows = [['Item', 'Qty', 'Cost'], ['a', 1, 2], ['b', 1, 2], ['Other costs', null, null], ['c', 1, 2], ['d', 1, 2], ['e', 1, 2]]
  const book = await open([{ name: 'S', cells: grid(rows) }])
  book.sheets[0]!.merges.push('A4:C4')
  expect(profileLists(book)).toEqual([])
})

test('a sum is a total only when it reads two or more cells of its column above it', async () => {
  const lists = async (rows: (string | number | null | FixtureCell)[][]) => listsOf(await open([{ name: 'S', cells: grid([['Item', 'Paid', 'Balance'], ...rows]) }]))
  // Each balance adds the amount of its row to the balance above.
  expect(await lists([['a', 1, 1], ...Array.from({ length: 5 }, (_, i) => ['b', 1, f(`SUM(C${i + 2},B${i + 3})`)])])).toEqual(['A1:C7 6'])
  // The header can be one of the two cells.
  const five = Array.from({ length: 5 }, () => ['x', 1, 2])
  expect(await lists([...five, ['Total', null, f('SUM(C1:C6)', 10)], ['Later', 1, 2]])).toEqual(['A1:C6 5'])
})

test('cells merged across the columns between two headers keep them in one list', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => [i + 1, 'Part', null, null, 2, 3, 6])
  const book = await open([{ name: 'S', cells: grid([['No', 'Description', null, null, 'Qty', 'Price', 'Amount'], ...rows]) }])
  book.sheets[0]!.merges.push(...Array.from({ length: 7 }, (_, i) => `B${i + 1}:D${i + 1}`))
  const lists = profileLists(book)
  expect(lists.map((l) => `${l.ref} ${l.columns.map((c) => c.name)}`)).toEqual(['A1:G7 No,Description,Qty,Price,Amount'])
})

test('a single line under a list is left out of it', async () => {
  const lists = async (count: number) => listsOf(await open([{ name: 'S', cells: grid([['Item', 'Qty', 'Cost'], ...Array.from({ length: count }, () => ['x', 1, 2]), ['Next table', null, null]]) }]))
  expect(await lists(5)).toEqual(['A1:C6 5'])
  expect(await lists(4)).toEqual([])
})

test('a big book leaves out side by side lists that run past the kept rows, and blanks for a table without its header', async () => {
  const rows = [['Item', 'Qty', 'Cost', null, 'Name', 'Paid', 'Due'], ...Array.from({ length: 80 }, (_, i) => [...(i < 5 ? ['x', 1, 2] : [null, null, null]), null, 'n', 1, 2])]
  const side = await open([{ name: 'S', cells: grid(rows) }], undefined, 100)
  expect(side.big).toBe(true)
  expect(listsOf(side)).toEqual(['A1:C6 5'])
  const cells = { E1: f('1+1', 2), ...grid([['Who', 'Paid'], ['a', 'Yes'], ['b', 'No']], 2) }
  const result = await readBook(new Blob([makeXlsx([{ name: 'S', cells }], { parts: table('T', 'A2:B4', ['Who', 'Paid']) })]), { maxText: 1 })
  if (!result.ok) throw new Error('refused')
  expect(profileLists(result.book)[0]!.columns).toEqual([{ name: 'Who' }, { name: 'Paid' }])
})

test('a sum that reads one cell above and itself is not a total', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => ['x', 1, i === 1 ? f('SUM(C2:C3)') : 2])
  expect(listsOf(await open([{ name: 'S', cells: grid([['Item', 'Paid', 'Balance'], ...rows]) }]))).toEqual(['A1:C7 6'])
})

test('a big table keeps blanks, except in a column with merged cells', async () => {
  const cells = grid([['Who', 'Paid'], ...Array.from({ length: 80 }, () => ['a', 'Yes'])])
  const book = await open([{ name: 'S', cells }], { parts: table('T', 'A1:B81', ['Who', 'Paid']) }, 100)
  expect(book.big).toBe(true)
  // The merged cell lies past the kept rows, so whether it holds anything is not known.
  book.sheets[0]!.merges.push('A60:A61')
  expect(profileLists(book)[0]!.columns).toEqual([{ name: 'Who' }, { name: 'Paid', blanks: 0 }])
})

test('a list names the single filled cell of a last line it left out', async () => {
  const rows = [['Name', 'Paid', 'Amount'], ...Array.from({ length: 8 }, (_, i) => [`P${i}`, 'Yes', i + 1])]
  const list = async (last: (string | null | FixtureCell)[]) => profileLists(await open([{ name: 'S', cells: grid([...rows, last]) }]))[0]!
  expect(await list(['Karim'])).toMatchObject({ ref: 'A1:C9', rows: 8, leftOut: 'A10' })
  for (const last of [[], [null, null, f('SUM(C2:C9)', 36)]]) {
    const other = await list(last)
    expect(other).toMatchObject({ ref: 'A1:C9', rows: 8 })
    expect(other).not.toHaveProperty('leftOut')
  }
})

test('gives a range only when the numbers of a column are of one kind', async () => {
  const formats = ['General', 'm/d/yyyy', '0%', '#,##0', 'h:mm', '0.00', '"BDT" 0', 'd-mmm', '[h]:mm', '[m]', '$#,##0', '$#,##0_);($#,##0)']
  const styles = { parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts>${formats.map((f, i) => `<numFmt numFmtId="${200 + i}" formatCode="${f.replaceAll('"', '&quot;')}"/>`).join('')}</numFmts><cellXfs>${formats.map((_, i) => `<xf numFmtId="${200 + i}"/>`).join('')}</cellXfs></styleSheet>` }, rels: rel('rId9', 'styles', 'styles.xml') }
  const text = (at: string, value: string) => `<c r="${at}" t="inlineStr"><is><t>${value}</t></is></c>`
  /** Six rows of one column, each as a value and the number of its format. */
  const holds = async (...values: [number, number][]) => {
    const rows = values.map(([value, style], i) => `<row r="${i + 2}">${text(`A${i + 2}`, `I${i}`)}<c r="B${i + 2}" s="${style}"><v>${value}</v></c><c r="C${i + 2}"><v>1</v></c></row>`)
    const header = `<row r="1">${text('A1', 'Item')}${text('B1', 'Value')}${text('C1', 'Qty')}</row>`
    const [list] = profileLists(await open([{ name: 'S', xml: `<sheetData>${header}${rows.join('')}</sheetData>` }], styles))
    return list!.columns[1]!.holds
  }
  const several = { kind: 'different-kinds' }
  expect(await holds([45000, 1], [0.05, 2], [12, 0], [600000, 3], [3, 0], [7, 0])).toEqual(several)
  expect(await holds([45000, 1], [45001, 7], [45002, 1], [45003, 1], [45004, 1], [45005, 7])).toMatchObject({ kind: 'numbers', minFmt: 'm/d/yyyy', maxFmt: 'd-mmm' })
  expect(await holds([0.25, 4], [0.5, 4], [0.75, 4], [0.3, 4], [0.4, 4], [0.6, 4])).toMatchObject({ kind: 'numbers', min: 0.25, max: 0.75, minFmt: 'h:mm' })
  expect(await holds([1, 3], [2.5, 5], [3, 3], [4, 0], [5, 3], [6, 5])).toEqual({ kind: 'numbers', min: 1, max: 6, minFmt: '#,##0', maxFmt: '0.00' })
  expect(await holds([0.1, 2], [0.2, 2], [0.3, 2], [0.4, 2], [0.5, 2], [0.6, 2])).toMatchObject({ kind: 'numbers', minFmt: '0%' })
  expect(await holds([1, 6], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0])).toEqual(several)
  // One day and one night of the month are not the same kind as a time.
  expect(await holds([45000, 1], [0.5, 4], [45002, 1], [45003, 1], [45004, 1], [45005, 1])).toEqual(several)
  expect(await holds([1, 10], [2, 11], [3, 10], [4, 11], [5, 10], [6, 11])).toMatchObject({ kind: 'numbers', min: 1, max: 6 })
  // Times that hide different days could read backwards. Elapsed time hides nothing.
  expect(await holds([0.9, 4], [1.4, 4], [1, 4], [1.1, 4], [1.2, 4], [1.2, 4])).toEqual({ kind: 'different', count: 5 })
  expect(await holds([1.2, 4], [1.4, 4], [1.3, 4], [1.5, 4], [1.6, 4], [1.7, 4])).toMatchObject({ kind: 'numbers', min: 1.2, max: 1.7 })
  expect(await holds([0.9, 8], [1.4, 8], [1, 8], [1.1, 8], [1.2, 9], [30, 9])).toMatchObject({ kind: 'numbers', min: 0.9, max: 30 })
  // 28:48 and 12:00, the second with a day behind it.
  expect(await holds([1.2, 8], [1.5, 4], [1.3, 4], [1.3, 4], [1.3, 4], [1.3, 4])).toEqual({ kind: 'different', count: 3 })
})

test('a result that others use only to work out a rate still counts as an end', async () => {
  const book = await open([
    { name: 'Data', cells: { A1: v(100), A2: v(60), A3: v(5) } },
    {
      name: 'Out',
      cells: {
        A1: v('Sales'), B1: f('Data!A1', 100),
        A2: v('Costs'), B2: f('Data!A2+Data!A3', 65),
        A3: v('Profit for the year'), B3: f('B1-B2', 35),
        A4: v('Kept from each 1.00 of sales'), B4: f('IFERROR(ROUND(B3/B1,2),0)', 0.35),
        A5: v('Each month'), B5: f('ROUND(B3/12,0)', 3),
        A7: v('Subtotal'), B7: f('Data!A1*2', 200),
        A8: v('Its share'), B8: f('B7/B1', 2),
        A9: v('Grand total'), B9: f('SUM(B7,Data!A3)', 205),
      },
    },
  ])
  // Sales stands below the line of the margin, but profit also takes it away. The subtotal is added up elsewhere.
  expect(results(book)).toEqual(['Out!B3', 'Out!B4', 'Out!B5', 'Out!B8', 'Out!B9'])
})

test('a result used in any other way than a plain division is not an end', async () => {
  for (const [formula, listed] of [
    ['B1/2', true], ['2/B1', true], ['ROUND(B1/B1,1)', true], ['IFERROR(B1/Data!A1,"-")', true], ['_xlfn.IFERROR(Data!A1/B1,0)', true],
    ['B1*2', false], ['B1/2+1', false], ['(B1-1)/2', false], ['B1/SUM(Data!A1:A2)', false], ['SUM(B1)/2', false], ['SUM(B1:B1)', false], ['IFERROR(B1/2,B1)', false], ['ABS(B1/2)', false], ['B1', false],
  ] as const) {
    const book = await open([{ name: 'Data', cells: { A1: v(2), A2: v(3) } }, { name: 'Out', cells: { A1: v('Profit'), B1: f('Data!A1*5', 10), A2: v('Other'), B2: f(formula, 1) } }])
    expect([formula, results(book).includes('Out!B1')]).toEqual([formula, listed])
  }
})

test('results that nothing reads are listed before those that are only divided', async () => {
  const cells: Cells = { A1: v('Hours'), B1: v(100) }
  for (let row = 2; row <= 7; row++) Object.assign(cells, { [`A${row}`]: v(`Helper ${row}`), [`B${row}`]: f(`$B$1*${row}`), [`A${row + 20}`]: v(`Rate ${row}`), [`B${row + 20}`]: f(`B${row}/8`) })
  Object.assign(cells, { A20: v('Profit for the year'), B20: f('B1*7', 700), A30: v('All rates'), B30: f('SUM(B22:B27)') })
  expect(results(await open([{ name: 'S', cells }]))).toEqual(['S!B2', 'S!B3', 'S!B4', 'S!B5', 'S!B20', 'S!B30'])
})

test('a result divided only on another sheet is listed', async () => {
  const sheets = (formula: string): FixtureSheet[] => [
    { name: 'In', cells: { A1: v('Sales'), B1: v(1000) } },
    { name: 'PL', cells: { A1: v('Profit'), B1: f('In!B1-400', 600) } },
    { name: 'Rates', cells: { A1: v('Margin'), B1: f(formula, 0.6) } },
  ]
  const listed = async (formula: string) => suggestResults(await open(sheets(formula)), buildGraph(await open(sheets(formula)))).map((r) => r.sheet)
  expect(await listed('PL!B1/In!B1')).toEqual(['Rates', 'PL'])
  // Any other use on another sheet, and the sheet is only a step on the way.
  expect(await listed('PL!B1*2')).toEqual(['Rates'])
  expect(await listed('PL!B1/In!B1+SUM(PL!B1:B2)')).toEqual(['Rates'])
})

test('a result that depends on itself is not listed as one that is only divided', async () => {
  const book = await open([{ name: 'S', cells: { A1: v('P'), B1: f('B2/2', 0), A2: v('Q'), B2: f('B1/2', 0), A3: v('Self'), B3: f('B3/2', 0), A4: v('Real'), B4: f('C4*2', 2), C4: v(1) } }])
  expect(results(book)).toEqual(['S!B4'])
})

test('dividing by a name that means one cell is a division', async () => {
  const listed = async (definition: string) => {
    const book = await open([{ name: 'S', cells: { A1: v('Sales'), B1: v(1000), A2: v('Profit'), B2: f('B1-400', 600), A3: v('Margin'), B3: f('B2/Sales', 0.6) } }], { book: `<definedNames><definedName name="Sales">${definition}</definedName></definedNames>` })
    return results(book)
  }
  expect(await listed('S!$B$1')).toEqual(['S!B2', 'S!B3'])
  // A name for more cells, or for a formula, is not one cell.
  expect(await listed('S!$B$1:$B$2')).toEqual(['S!B3'])
  expect(await listed('OFFSET(S!$B$1,0,0)')).toEqual(['S!B3'])
})

test('a margin that nothing reads does not take the row of its profit', async () => {
  const book = await open([{ name: 'S', cells: { A2: v('Sales'), B2: f('D1*10', 100), A3: v('Costs'), B3: f('D1*6', 60), A4: v('Profit'), B4: f('B2-B3', 40), C4: f('B4/B2', 0.4), D1: v(10) } }])
  expect(results(book)).toEqual(['S!B4'])
})

test('a profit divided by many rows that nothing reads is listed before them', async () => {
  const cells: Cells = { A3: v('Profit'), B3: f('D1*4', 40), D1: v(10) }
  for (let row = 10; row <= 16; row++) Object.assign(cells, { [`A${row}`]: v(`Per ${row}`), [`B${row}`]: f(`B3/${row}`) })
  expect(results(await open([{ name: 'S', cells }]))).toEqual(['S!B3', 'S!B10', 'S!B11', 'S!B12', 'S!B13', 'S!B14'])
})

test('rates on another sheet do not keep the profit out', async () => {
  const rates: Cells = {}
  for (let row = 1; row <= 6; row++) Object.assign(rates, { [`A${row}`]: v(`Rate ${row}`), [`B${row}`]: f(`PL!B1/${row}`) })
  const book = await open([{ name: 'PL', cells: { A1: v('Profit'), B1: f('C1*4', 40), C1: v(10) } }, { name: 'Rates', cells: rates }])
  expect(results(book)).toEqual(['Rates!B1', 'Rates!B2', 'Rates!B3', 'Rates!B4', 'Rates!B5', 'PL!B1'])
})

test('many formulas that find their cells while they work are no circle, and are quickly listed', async () => {
  const cells: Cells = {}
  for (let row = 1; row <= 4000; row++) Object.assign(cells, { [`A${row}`]: v(`Item ${row}`), [`B${row}`]: f(`OFFSET($D$1,0,${row})`), [`C${row}`]: f(`B${row}/2`) })
  const book = await open([{ name: 'S', cells }])
  const graph = buildGraph(book)
  const started = performance.now()
  const found = suggestResults(book, graph)
  expect(performance.now() - started).toBeLessThan(700)
  expect(found.map((r) => [r.row, r.col])).toEqual([1, 2, 3, 4, 5, 6].map((row) => [row, 2]))
}, 30_000)

test('a circle through blocks is found, and a long chain without one is not', async () => {
  const listed = async (cells: Cells) => results(await open([{ name: 'S', cells }]))
  // B1 is in the block that B2 adds up, and B2 is what B1 copies.
  expect(await listed({ A1: v('Part'), B1: f('B2*1'), A2: v('All'), B2: f('SUM(B1:B1,C1:C3)'), A3: v('Share'), B3: f('B1/2') })).toEqual(['S!B3'])
  const cells: Cells = { A1: v('Start'), B1: f('C1*1'), C1: v(1) }
  for (let row = 2; row <= 3000; row++) cells[`B${row}`] = f(`SUM($B$1:B${row - 1})`)
  Object.assign(cells, { A3001: v('Half'), B3001: f('B3000/2') })
  expect(await listed(cells)).toEqual(['S!B3001'])
}, 30_000)
