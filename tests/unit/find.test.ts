import { afterEach, expect, test, vi } from 'vitest'
import { find } from '../../src/analysis/find'
import { readBook } from '../../src/package/read'
import type { CellRef, RawBook } from '../../src/types'
import { type FixtureCell, type FixtureSheet, MAIN, makeXlsx, rel } from '../fixtures/make'

afterEach(() => vi.restoreAllMocks())

async function open(sheets: FixtureSheet[], maxCells?: number): Promise<RawBook> {
  const styles = { rels: rel('rId20', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts><numFmt numFmtId="164" formatCode="$#,##0"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="3"/><xf numFmtId="164"/><xf numFmtId="39"/></cellXfs></styleSheet>` } }
  const result = await readBook(new Blob([makeXlsx(sheets, styles)]), maxCells === undefined ? {} : { maxCells })
  if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
  return result.book
}

const v = (value: FixtureCell['value'], style?: number): FixtureCell => ({ value, ...(style && { style }) })
const costs = (): FixtureSheet[] => [
  { name: 'Costs', cells: { A1: v('Item'), B1: v('Jan'), C1: v('Feb'), A2: v('Rent'), B2: v(4200, 1), C2: v(4300, 1), A3: v('Food'), B3: v(300), C3: v(421) } },
  { name: 'ভাড়া', cells: { A1: v('বাড়ি ভাড়া'), B1: v(77) } },
]
const COLUMNS = 'ABCDEFGHIJ'
const run = async (book: RawBook, text: string, main: CellRef[] = [], newer = () => false) => {
  const found = await find(book, text, { main, corrections: {}, newer })
  return { ...found, cells: found.cells.map((c) => `${c.sheet}!${COLUMNS[c.cell.col - 1]}${c.cell.row}`) }
}

test('every word is in the sheet name, the label or the cell’s own text, without case', async () => {
  const book = await open(costs())
  expect(await run(book, 'rent JAN')).toEqual({ sheets: [], cells: ['Costs!B2'], more: false })
  expect((await run(book, 'costs food')).cells).toEqual(['Costs!B3', 'Costs!C3'])
  // A sheet whose name has every word is named too.
  expect((await run(book, 'cost')).sheets).toEqual(['Costs'])
})

test('a number finds the values that start with it, separators left out', async () => {
  const book = await open(costs())
  expect((await run(book, '4,2')).cells).toEqual(['Costs!B2', 'Costs!C3'])
  expect((await run(book, '4 30')).cells).toEqual(['Costs!C2'])
  expect((await run(book, '999')).cells).toEqual([])
})

test('finds Bangla text', async () => {
  const found = await run(await open(costs()), 'ভাড়া')
  expect(found.sheets).toEqual(['ভাড়া'])
  expect(found.cells).toEqual(['ভাড়া!B1'])
})

test('says nothing found, also for no words and for an address', async () => {
  const book = await open(costs())
  for (const text of ['xyz', '  ', '', 'b2']) expect([text, await run(book, text)]).toEqual([text, { sheets: [], cells: [], more: false }])
})

test('main results come first, then numbers and results before texts, in the order of the sheets, eight at most', async () => {
  const cells = Object.fromEntries([[`A1`, v('Fee')], ...Array.from({ length: 9 }, (_, i) => [`A${i + 2}`, v(i)])])
  const book = await open([{ name: 'S', cells }])
  const all = await run(book, 'fee', [{ sheet: 'S', row: 9, col: 1 }])
  expect(all.cells).toEqual(['S!A9', 'S!A2', 'S!A3', 'S!A4', 'S!A5', 'S!A6', 'S!A7', 'S!A8'])
  expect(all.more).toBe(true)
  delete cells.A9
  expect((await run(await open([{ name: 'S', cells }]), 'fee')).more).toBe(false)
})

/** A clock that moves on by `step` each time it is looked at. */
function clock(step: number) {
  let now = 0
  return vi.spyOn(performance, 'now').mockImplementation(() => (now += step))
}
const long = () => open([{ name: 'S', cells: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`A${i + 1}`, v(i)])) }])

test('pauses in between, and a newer search ends it', async () => {
  const book = await long()
  clock(20)
  let other = false
  setTimeout(() => (other = true), 0)
  let asked = 0
  await expect(run(book, 'nothing', [], () => (asked++, other))).rejects.toMatchObject({ name: 'AbortError' })
  expect(asked).toBeGreaterThan(0)
})

test('after 3 seconds it gives what there is, and says so', async () => {
  const book = await long()
  clock(100)
  const found = await run(book, '1')
  expect(found.partly).toBe(true)
  expect(found.cells.length).toBeGreaterThan(0)
  expect(found.cells.length).toBeLessThan(8)
})

test('a big book is searched in its sheet names and the rows it kept, and says so', async () => {
  const cells = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`A${i + 1}`, v(`row ${i + 1}`)]))
  const book = await open([{ name: 'Big', cells }], 10)
  expect(await run(book, 'row 3')).toMatchObject({ cells: expect.arrayContaining(['Big!A3']), partly: true })
  expect(await run(book, 'row 99')).toEqual({ sheets: [], cells: [], more: false, partly: true })
})

test('a currency sign, a minus or a bracket before the number is passed over', async () => {
  const book = await open([{ name: 'S', cells: { A1: v(1200, 2), B1: v(-1200, 3), C1: v(-1200), D1: v(-1200, 2), E1: v(91200) } }])
  expect((await run(book, '1200')).cells).toEqual(['S!A1', 'S!B1', 'S!C1', 'S!D1'])
  expect((await run(book, '$1,200')).cells).toEqual(['S!A1', 'S!B1', 'S!C1', 'S!D1'])
  // With a minus or a bracket only what is below zero.
  for (const text of ['-1200', '-$1,200', '(1200)', '$-1200']) expect([text, (await run(book, text)).cells]).toEqual([text, ['S!B1', 'S!C1', 'S!D1']])
  // Typed with its decimals, only what shows them.
  expect((await run(book, '(1,200.00)')).cells).toEqual(['S!B1'])
})

test('a text that names a number in the list is left out, and other texts with the same words stay', async () => {
  const book = await open([{ name: 'S', cells: { A3: v('Item'), B3: v('Jan'), A4: v('Rent'), B4: v(50), A5: v('Rent agreement signed'), B5: v('yes') } }])
  expect((await run(book, 'rent')).cells).toEqual(['S!B4', 'S!A5', 'S!B5'])
  // A heading above a number names it as the text on its left does.
  expect((await run(await open(costs()), 'jan')).cells).toEqual(['Costs!B2', 'Costs!B3', 'Costs!C1'])
})

test('five sheets at most, and there are more then', async () => {
  const sheets = (count: number) => open(Array.from({ length: count }, (_, i) => ({ name: `Month ${i + 1}`, cells: { A1: v(i) } })))
  const named = async (count: number) => {
    const { sheets: found, more } = await run(await sheets(count), 'month', [])
    return [found.length, more]
  }
  expect(await named(5)).toEqual([5, false])
  expect(await named(6)).toEqual([5, true])
})
