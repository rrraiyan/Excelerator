import { expect, test } from 'vitest'
import { breakdown, sourceOf } from '../../src/analysis/breakdown'
import { readBook } from '../../src/package/read'
import { parseArea } from '../../src/package/refs'
import { type CellRef, key, type RawBook } from '../../src/types'
import { type FixtureCell, type FixtureSheet, MAIN, makeXlsx, rel } from '../fixtures/make'

type Cells = Record<string, FixtureCell>

async function open(sheets: FixtureSheet[]): Promise<RawBook> {
  const result = await readBook(new Blob([makeXlsx(sheets)]))
  if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
  return result.book
}

const v = (value: FixtureCell['value']): FixtureCell => ({ value })
const f = (formula: string, value?: FixtureCell['value']): FixtureCell => ({ formula, ...(value !== undefined && { value }) })
const ref = (address: string, sheet = 'S'): CellRef => {
  const { r1: row, c1: col } = parseArea('', address)!
  return { sheet, row, col }
}
const COLUMNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const at = (r: CellRef) => COLUMNS[r.col - 1]! + r.row

/** The breakdown of a formula placed in H10, with its lines as short texts such as "- B7". */
async function of(formula: string, stored: FixtureCell['value'], cells: Cells = {}, others: FixtureSheet[] = []) {
  const book = await open([{ name: 'S', cells: { B2: v(10), B3: v(20), B4: v(30), B5: v(40), B7: v(5), ...cells, H10: f(formula, stored) } }, ...others])
  const found = breakdown(book, ref('H10'), {})
  return found && { how: found.how, lines: found.lines.map((l) => `${l.sign} ${'ref' in l ? (l.ref.sheet === 'S' ? '' : `${l.ref.sheet}!`) + at(l.ref) : l.number}`) }
}

test('a single reference is a copy', async () => {
  expect(await of('B2', 10)).toEqual({ how: 'copy', lines: ['+ B2'] })
  expect(await of('+T!A1', 3, {}, [{ name: 'T', cells: { A1: v(3) } }])).toEqual({ how: 'copy', lines: ['+ T!A1'] })
})

test('a chain of plus and minus, with the cells of each SUM counted one by one', async () => {
  expect(await of('SUM(B2:B5)-B7', 95)).toEqual({ how: 'steps', lines: ['+ B2', '+ B3', '+ B4', '+ B5', '- B7'] })
  expect(await of('SUM(B2:B3,B5)+B7', 75)).toEqual({ how: 'added', lines: ['+ B2', '+ B3', '+ B5', '+ B7'] })
  expect(await of('SUM(B2:B4)', 60)).toEqual({ how: 'added', lines: ['+ B2', '+ B3', '+ B4'] })
  // A number written in the formula is a line of its own, and a cell used twice stands twice.
  expect(await of('B2+B2+1.5', 21.5)).toEqual({ how: 'added', lines: ['+ B2', '+ B2', '+ 1.5'] })
})

test('signs turn round inside a subtracted bracket', async () => {
  expect((await of('B5-(B2+B3)', 10))!.lines).toEqual(['+ B5', '- B2', '- B3'])
  expect((await of('B5-(B3-B2)', 30))!.lines).toEqual(['+ B5', '- B3', '+ B2'])
  expect((await of('B5-SUM(B2:B3)', 10))!.lines).toEqual(['+ B5', '- B2', '- B3'])
  expect((await of('-B2+B3', 10))!.lines).toEqual(['- B2', '+ B3'])
})

test('a chain of times and divided by, with signs turning round inside a divisor', async () => {
  expect(await of('B2*B3/B7', 40)).toEqual({ how: 'steps', lines: ['* B2', '* B3', '/ B7'] })
  expect((await of('B5/(B2*B7)', 0.8))!.lines).toEqual(['* B5', '/ B2', '/ B7'])
  expect((await of('B5/(B3/B2)', 20))!.lines).toEqual(['* B5', '/ B3', '* B2'])
  expect(await of('B2*3', 30)).toEqual({ how: 'steps', lines: ['* B2', '* 3'] })
})

test('AVERAGE alone', async () => {
  expect(await of('AVERAGE(B2:B5)', 25)).toEqual({ how: 'average', lines: ['+ B2', '+ B3', '+ B4', '+ B5'] })
  expect(await of('AVERAGE(B2:B5)+1', 26)).toBeUndefined()
})

test('everything else has none', async () => {
  for (const [formula, stored] of [
    ['B2*B3+B4', 230], ['(B2+B3)*2', 60], ['SUM(B2:B3)*2', 60], ['-B2*B3', -200], ['-(B2*B3)', -200], ['B2^2', 100], ['B2=B3', 0],
    ['ROUND(B2,0)', 10], ['SUM(B2,5)', 15], ['SUM(B2:B3*1)', 30], ['MAX(B2:B5)', 40], ['B2:B3+1', 11], ['5', 5], ['AVERAGE(B2,7)', 8.5],
  ] as const)
    expect([formula, await of(formula, stored)]).toEqual([formula, undefined])
})

test('SUM and AVERAGE leave out blank, text and true cells of a block', async () => {
  expect((await of('SUM(C1:C4)', 3, { C1: v(1), C2: v('x'), C4: v(2) }))!.lines).toEqual(['+ C1', '+ C4'])
  expect((await of('AVERAGE(C1:C4)', 1.5, { C1: v(1), C2: v(true), C4: v(2) }))!.lines).toEqual(['+ C1', '+ C4'])
  // One referred to on its own is left out too.
  expect((await of('SUM(C1,B2)', 10, { C1: v('x') }))!.lines).toEqual(['+ B2'])
})

test('a blank cell used directly in a chain counts as 0 and keeps its line', async () => {
  expect((await of('B2+C1', 10))!.lines).toEqual(['+ B2', '+ C1'])
  expect(await of('C1', 0)).toEqual({ how: 'copy', lines: ['+ C1'] })
})

test('text, true or a result without a stored value in a chain gives none', async () => {
  expect(await of('B2+C1', 10, { C1: v('x') })).toBeUndefined()
  expect(await of('B2+C1', 11, { C1: v(true) })).toBeUndefined()
  expect(await of('B2+C1', 10, { C1: f('1-1') })).toBeUndefined()
  expect(await of('SUM(B2,C1)', 10, { C1: f('1-1') })).toBeUndefined()
})

test('lines that do not give the stored value are not shown', async () => {
  expect(await of('SUM(B2:B5)-B7', 96)).toBeUndefined()
  expect(await of('B2', 11)).toBeUndefined()
  expect(await of('AVERAGE(B2:B5)', 26)).toBeUndefined()
  expect(await of('B2/C1', 5)).toBeUndefined()
  // Within the usual tolerance it is the same number.
  expect(await of('B2/3', 3.33333333333333)).toBeDefined()
})

test('never for a formula without a stored number, an array formula or a what-if table', async () => {
  expect(await of('B2', undefined)).toBeUndefined()
  expect(await of('B2&""', '10')).toBeUndefined()
  const xml = '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f t="array" ref="B1:B2">A1</f><v>1</v></c></row><row r="2"><c r="B2"><v>1</v></c></row></sheetData>'
  const book = await open([{ name: 'S', xml }])
  expect(breakdown(book, ref('B1'), {})).toBeUndefined()
  expect(breakdown(book, ref('B2'), {})).toBeUndefined()
  expect(breakdown(book, ref('A1'), {})).toBeUndefined()
})

test('at most 24 lines', async () => {
  const column = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`C${i + 1}`, v(1)]))
  expect((await of('SUM(C1:C24)', 24, column(24)))!.lines).toHaveLength(24)
  expect(await of('SUM(C1:C25)', 25, column(25))).toBeUndefined()
  expect(await of('SUM(C:C)', 25, column(25))).toBeUndefined()
})

test('none when a line’s row was not read', async () => {
  const book = await open([{ name: 'S', cells: { B2: v(10), B3: v(20), H10: f('SUM(B2:B3)', 30) } }])
  expect(breakdown(book, ref('H10'), {}, (area) => area.r2 < 3)).toBeUndefined()
  expect(breakdown(book, ref('H10'), {}, () => true)).toBeDefined()
})

test('share is the size beside the largest line, for two or more cells added or taken away', async () => {
  const shares = async (formula: string, stored: number) => {
    const book = await open([{ name: 'S', cells: { B2: v(10), B3: v(20), B4: v(-40), H10: f(formula, stored) } }])
    return breakdown(book, ref('H10'), {})!.lines.map((l) => ('ref' in l ? l.share : 'none'))
  }
  expect(await shares('B2+B3+B4', -10)).toEqual([0.25, 0.5, 1])
  expect(await shares('B2+B3-80', -50)).toEqual([0.125, 0.25, 'none'])
  expect(await shares('B2+B3', 30)).toEqual([0.5, 1])
  // One bar alone says nothing.
  expect(await shares('B3-5', 15)).toEqual([undefined, 'none'])
  expect(await shares('B2*B3*B4', -8000)).toEqual([undefined, undefined, undefined])
  expect(await shares('AVERAGE(B2:B4)', -10 / 3)).toEqual([undefined, undefined, undefined])
  expect(await shares('C1+C2+C3', 0)).toEqual([undefined, undefined, undefined])
})

test('while a number is tried, `was` is the size it had, on the same scale', async () => {
  const book = await open([{ name: 'S', cells: { B2: v(10), B3: v(20), H10: f('B2-B3', -10) } }])
  const lines = (tried: Record<string, number>) => breakdown(book, ref('H10'), {}, () => true, new Map(Object.entries(tried).map(([at, n]) => [key(ref(at)), n])))!.lines.map((l) => ('ref' in l ? [l.share, l.was] : []))
  expect(await lines({ B2: 40, H10: 20 })).toEqual([[1, 0.25], [0.5, undefined]])
  // The scale also has room for what it was.
  expect(await lines({ B3: 5, H10: 5 })).toEqual([[0.5, undefined], [0.25, 1]])
})

test('a line has the label and the stored value of its cell', async () => {
  const book = await open([{ name: 'S', cells: { A2: v('Rent'), B2: { value: 10 }, H10: f('B2', 10) } }])
  expect(breakdown(book, ref('H10'), {})!.lines).toEqual([{ sign: '+', ref: ref('B2'), label: 'Rent', value: 10 }])
  expect(breakdown(book, ref('H10'), { [JSON.stringify(['S', 2, 2])]: 'Mine' })!.lines[0]).toMatchObject({ label: 'Mine' })
})

// Rounded

/** Whether the lines of a formula in H10 are said to look off. Styles are 1 on, in the order of `formats`. */
async function rounded(formats: string[], formula: string, stored: number, style: number, cells: Cells) {
  const xfs = formats.map((_, i) => `<xf numFmtId="${200 + i}"/>`).join('')
  const parts = { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts>${formats.map((x, i) => `<numFmt numFmtId="${200 + i}" formatCode="${x.replaceAll('"', '&quot;')}"/>`).join('')}</numFmts><cellXfs><xf numFmtId="0"/>${xfs}</cellXfs></styleSheet>` }
  const result = await readBook(new Blob([makeXlsx([{ name: 'S', cells: { ...cells, H10: { formula, value: stored, style } } }], { parts, rels: rel('rId900', 'styles', 'styles.xml') })]))
  if (!result.ok) throw new Error('refused')
  const found = breakdown(result.book, ref('H10'), {})
  if (!found) throw new Error('no breakdown')
  return !!found.rounded
}
const s = (value: number, style: number): FixtureCell => ({ value, style })

test('numbers whose rounded texts do not give the rounded total are said to be rounded', async () => {
  const formats = ['#,##0', '0%', '"$"#,##0.00;("$"#,##0.00)', '0.00', '#,##0_);(#,##0)']
  expect(await rounded(formats, 'B1+B2', 2.8, 1, { B1: s(1.4, 1), B2: s(1.4, 1) })).toBe(true)
  expect(await rounded(formats, 'B1+B2', 6, 1, { B1: s(3, 1), B2: s(3, 1) })).toBe(false)
  expect(await rounded(formats, 'B1+B2', 0.028, 2, { B1: s(0.014, 2), B2: s(0.014, 2) })).toBe(true)
  expect(await rounded(formats, 'B1*B2', 24, 1, { B1: s(200, 1), B2: s(0.12, 2) })).toBe(false)
  expect(await rounded(formats, 'B1-B2', -400, 3, { B1: s(-500, 3), B2: s(-100, 3) })).toBe(false)
  expect(await rounded(formats, 'B1+B2', 0.01, 3, { B1: s(0.005, 3), B2: s(0.005, 3) })).toBe(true)
  expect(await rounded(formats, 'B1/3', 1 / 3, 4, { B1: s(1, 1) })).toBe(false)
  expect(await rounded(formats, 'AVERAGE(B1:B2)', 1.5, 1, { B1: s(1, 1), B2: s(2, 1) })).toBe(false)
  expect(await rounded(formats, 'AVERAGE(B1:B2)', 1.4, 1, { B1: s(1.4, 1), B2: s(1.4, 1) })).toBe(false)
  expect(await rounded(formats, 'B1+B2', -2.8, 5, { B1: s(-1.4, 5), B2: s(-1.4, 5) })).toBe(true)
  // An empty cell counts as nothing, and a copy is one number.
  expect(await rounded(formats, 'B1+B2', 5, 1, { B1: s(5, 1) })).toBe(false)
  expect(await rounded(formats, 'B1', 1.4, 4, { B1: s(1.4, 1) })).toBe(false)
  // Without a format the whole number shows.
  expect(await rounded(formats, 'B1+B2', 2000000.5, 0, { B1: s(1500000, 0), B2: s(500000.5, 0) })).toBe(false)
})

test('nothing is said about dates, times and scaled numbers', async () => {
  expect(await rounded(['d mmm'], 'B1+7', 46057, 1, { B1: s(46050, 1) })).toBe(false)
  expect(await rounded(['mmm-yy'], 'B1+30', 46053, 1, { B1: s(46023, 1) })).toBe(false)
  expect(await rounded(['h:mm'], 'B1+B2', 0.75, 1, { B1: s(0.5, 1), B2: s(0.25, 1) })).toBe(false)
  expect(await rounded(['0.0,,"M"', '#,##0'], 'B1+2000000', 3500000, 2, { B1: s(1500000, 1) })).toBe(false)
  expect(await rounded(['0.0,,"M"', '#,##0'], 'B1+B2', 3500000, 1, { B1: s(1500000, 2), B2: s(2000000, 2) })).toBe(false)
  // Words of its own make it something other than a plain number.
  expect(await rounded(['0" days"'], 'B1+B2', 2.8, 1, { B1: s(1.4, 1), B2: s(1.4, 1) })).toBe(false)
})

// Copies

const all = () => true
const source = async (cells: Cells, start: string, matched: (r: CellRef) => boolean = all) => {
  const book = await open([{ name: 'S', cells }])
  const found = sourceOf(book, ref(start), matched)
  return found && { at: at({ sheet: 'S', row: found.area.r1, col: found.area.c1 }), via: found.via.map(at) }
}

test('a copy of a copy leads to the first cell that is not one, through both', async () => {
  const cells = { A1: v(5), B1: f('A1', 5), C1: f('B1', 5) }
  expect(await source(cells, 'C1')).toEqual({ at: 'A1', via: ['C1', 'B1'] })
  expect(await source(cells, 'A1')).toBeUndefined()
  expect(await source({ A1: f('1+1', 2), B1: f('A1', 2) }, 'B1')).toEqual({ at: 'A1', via: ['B1'] })
})

test('a copy is only followed through results that were matched', async () => {
  const cells = { A1: v(5), B1: f('A1', 5), C1: f('B1', 5) }
  expect(await source(cells, 'C1', (r) => r.col === 3)).toEqual({ at: 'B1', via: ['C1'] })
  expect(await source(cells, 'C1', () => false)).toBeUndefined()
})

test('a loop of copies ends, and so does a very long way', async () => {
  expect(await source({ A1: f('B1', 0), B1: f('A1', 0) }, 'A1')).toBeUndefined()
  expect(await source({ A1: f('A1', 0) }, 'A1')).toBeUndefined()
  const chain = (n: number) => Object.fromEntries(Array.from({ length: n + 1 }, (_, i) => [`A${i + 1}`, i === n ? v(1) : f(`A${i + 2}`, 1)]))
  expect((await source(chain(20), 'A1'))!.via).toHaveLength(20)
  expect(await source(chain(21), 'A1')).toBeUndefined()
})
