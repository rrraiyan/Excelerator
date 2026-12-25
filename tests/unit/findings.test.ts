import { expect, test } from 'vitest'
import { findThings, looksUpCells, namedSheets, wordsOfOne } from '../../src/analysis/findings'
import { buildGraph } from '../../src/engine/graph'
import { readBook } from '../../src/package/read'
import { key, type RawBook, type Trust } from '../../src/types'
import { type FixtureCell, type FixtureExtras, type FixtureSheet, makeXlsx, rel, rels, MAIN } from '../fixtures/make'

type Cells = Record<string, FixtureCell>

async function open(sheets: FixtureSheet[], extras?: FixtureExtras, maxCells?: number): Promise<RawBook> {
  const result = await readBook(new Blob([makeXlsx(sheets, extras)]), maxCells === undefined ? {} : { maxCells })
  if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
  return result.book
}

const v = (value: FixtureCell['value']): FixtureCell => ({ value })
const f = (formula: string, value: FixtureCell['value'] = 1): FixtureCell => ({ formula, value })
const address = (r: { row: number; col: number }) => 'ABCDEFGHIJ'[r.col - 1]! + r.row
const things = (book: RawBook, kind: string, trust = new Map<string, Trust>()) => findThings(book, trust).filter((t) => t.kind === kind)
const found = (book: RawBook, kind: string) => things(book, kind).flatMap((t) => t.refs.map((r) => `${r.sheet}!${address(r)}`))

// Typed over

/** Column B doubles column A in rows 1 to 7. */
const doubled = (rows: number[]): Cells => Object.fromEntries(rows.flatMap((r) => [[`A${r}`, v(r)], [`B${r}`, f(`A${r}*2`, r * 2)]]))

test('one typed number inside six matching formulas is typed over', async () => {
  const book = await open([{ name: 'Calc', cells: { ...doubled([1, 2, 3, 5, 6, 7]), A4: v('Rent'), B4: v(99) } }])
  expect(things(book, 'typed-over')).toEqual([
    {
      id: '["typed-over","Calc",4,2]',
      kind: 'typed-over',
      refs: [{ sheet: 'Calc', row: 4, col: 2 }],
      title: 'Rent on sheet Calc is a typed number where the cells around it use a formula',
      why: 'The cells around it use a formula. A typed number stays the same when the others change.',
      act: 'Ask whether it was typed on purpose.',
    },
  ])
  const across = await open([{ name: 'S', cells: { A1: f('A9+1'), B1: f('B9+1'), C1: f('C9+1'), D1: v(5), E1: f('E9+1'), F1: f('F9+1'), G1: f('G9+1') } }])
  expect(found(across, 'typed-over')).toEqual(['S!D1'])
})

test('not typed over without six matching formulas on two sides', async () => {
  expect(found(await open([{ name: 'S', cells: { ...doubled([1, 2, 3, 5, 6]), B4: v(99) } }]), 'typed-over')).toEqual([])
  // A typed total under its column, however long.
  expect(found(await open([{ name: 'S', cells: { ...doubled([1, 2, 3, 4, 5, 6, 7]), B8: v(56) } }]), 'typed-over')).toEqual([])
  const other = { ...doubled([1, 2, 3]), ...Object.fromEntries([5, 6, 7].map((r) => [`B${r}`, f(`A${r}*3`)])), B4: v(99) }
  expect(found(await open([{ name: 'S', cells: other }]), 'typed-over')).toEqual([])
  // The run is broken by a gap.
  expect(found(await open([{ name: 'S', cells: { ...doubled([1, 3, 4, 6, 7, 8]), B5: v(99) } }]), 'typed-over')).toEqual([])
})

// Errors and unmatched results

const na = { error: '#N/A' }
const div = { error: '#DIV/0!' }

test('counts the error values of each sheet and names the most common', async () => {
  const book = await open([{ name: 'A', cells: { A1: v(na), A2: f('1/0', div), A3: f('2/0', div) } }, { name: 'B', cells: { A1: v(na) } }, { name: 'C', cells: { A1: v(na), A2: v(div) } }])
  expect(things(book, 'error').map((t) => [t.title, t.refs.length])).toEqual([
    ['3 cells on sheet A show an error, most often #DIV/0!', 3],
    ['1 cell on sheet B shows the error #N/A', 1],
    ['2 cells on sheet C show an error, such as #N/A', 2],
  ])
})

test('keeps at most 100 cells and gives the full number', async () => {
  const [thing] = things(await open([{ name: 'S', cells: Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`A${i + 1}`, v(na)])) }]), 'error')
  expect(thing!.title).toBe('150 cells on sheet S show the error #N/A')
  expect(thing!.refs).toHaveLength(100)
})

test('a big book counts errors from its columns', async () => {
  const book = await open([{ name: 'S', cells: Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`A${i + 1}`, v(na)])) }], undefined, 10)
  expect(book.big).toBe(true)
  const [thing] = findThings(book, new Map())
  expect(thing!.title).toBe('80 cells on sheet S show an error, such as #N/A')
  expect(thing!.refs).toHaveLength(50)
})

test('only a mismatch is unmatched', async () => {
  const book = await open([{ name: 'S', cells: { A1: f('1'), A2: f('2'), A3: f('3'), A4: f('4') } }])
  const trust = new Map<string, Trust>((['mismatch', 'random', 'nostored', 'matched'] as const).map((t, i) => [key({ sheet: 'S', row: i + 1, col: 1 }), t]))
  expect(things(book, 'unmatched', trust)).toEqual([{ kind: 'unmatched', refs: [{ sheet: 'S', row: 1, col: 1 }], id: '["unmatched","S",1,1]', title: 'We could not confirm 1 result on sheet S', why: 'We worked it out ourselves and could not get the same result. You see the one from Excel.', act: 'Open the file in Excel and press Ctrl+Alt+F9 to work it out again. If the number stays the same, it is up to date.' }])
  trust.set(key({ sheet: 'S', row: 2, col: 1 }), 'mismatch')
  expect(things(book, 'unmatched', trust)[0]).toMatchObject({ title: 'We could not confirm 2 results on sheet S', why: 'We worked them out ourselves and could not get the same results. You see the ones from Excel.' })
})

// Links to other files, and hidden sheets

const external = (targets: string[]) => ({
  book: `<externalReferences>${targets.map((_, i) => `<externalReference r:id="rId${i + 20}"/>`).join('')}</externalReferences>`,
  rels: targets.map((_, i) => rel(`rId${i + 20}`, 'externalLink', `externalLinks/externalLink${i + 1}.xml`)).join(''),
  parts: Object.fromEntries(
    targets.flatMap((target, i) => [
      [`xl/externalLinks/externalLink${i + 1}.xml`, `<externalLink xmlns="${MAIN}"/>`],
      [`xl/externalLinks/_rels/externalLink${i + 1}.xml.rels`, rels(rel('rId1', 'externalLinkPath', target, 'External'))],
    ]),
  ),
})

test('names the other files without their folders, and the cells that use them', async () => {
  const cells: Cells = { A1: f('[1]Sheet1!A1'), A2: f("SUM('[1]My sheet'!A1:A3)"), A3: f('[1]!Rate'), A4: f('"[1]Sheet1!A1"'), A5: f('[0]!Own'), A6: f('SUM(T[1])'), A7: f('T[[#This Row],[1]]*2') }
  const book = await open([{ name: 'S', cells }], external(['file:///C:\\Some%20folder\\Prices.xlsx']))
  expect(things(book, 'external')).toEqual([
    {
      id: '["external","S",1,1]',
      kind: 'external',
      refs: [1, 2, 3].map((row) => ({ sheet: 'S', row, col: 1 })),
      title: '3 cells on sheet S use another file: Prices.xlsx',
      why: 'If the other file changes or moves, these numbers can be out of date.',
      act: 'Ask for the other file, or check that the numbers are current.',
    },
  ])
  const many = await open([{ name: 'S', cells: { A1: v(1) } }], external(['a.xlsx', 'b.xlsx', 'c.xlsx', 'd.xlsx', 'e.xlsx', '../f.xlsx']))
  expect(things(many, 'external')[0]!.title).toBe('This workbook links to other files: a.xlsx, b.xlsx, c.xlsx, d.xlsx, e.xlsx and 1 more')
})

test('speaks of several hidden sheets in the plural', async () => {
  const book = await open([{ name: 'A', cells: { A1: v(1) } }, { name: 'B', state: 'hidden' }, { name: 'C', state: 'hidden' }])
  expect(checks(book, 'hidden').map((t) => [t.why, t.act])).toEqual([['Hidden sheets can still pass numbers to the others.', 'Open them here to see what they hold.']])
})

test('names the hidden sheets in one entry, after the other kinds', async () => {
  const book = await open([{ name: 'Seen', cells: { A1: v(na) } }, { name: 'Old', cells: { B2: v(1) }, state: 'hidden' }])
  expect(findThings(book, new Map()).map((t) => t.kind)).toEqual(['error', 'hidden'])
  expect(things(book, 'hidden')).toEqual([
    { id: '["hidden","Old",1,1]', kind: 'hidden', refs: [{ sheet: 'Old', row: 1, col: 1 }], sheet: 'Old', title: 'The sheet Old is hidden', why: 'A hidden sheet can still pass numbers to the others.', act: 'Open it here to see what it holds.' },
  ])
  const two = await open([{ name: 'Seen', cells: {} }, { name: 'Old', cells: {}, state: 'hidden' }, { name: 'Older', cells: {}, state: 'veryHidden' }])
  expect(things(two, 'hidden')[0]!.title).toBe('2 sheets are hidden: Old and Older')
})

test('names the files that formulas use apart from those they do not', async () => {
  const links = external(['a.xlsx', 'b.xlsx', 'c.xlsx'])
  const text = async (cells: Cells) => things(await open([{ name: 'S', cells }], links), 'external')[0]!.title
  expect(await text({ A1: f('[2]Sheet1!A1') })).toBe('1 cell on sheet S uses another file: b.xlsx. This workbook also links to other files: a.xlsx and c.xlsx')
  expect(await text({ A1: f('[1]Sheet1!A1+[3]Sheet1!A1'), A2: f("'[1]My sheet'!A1") })).toBe('2 cells on sheet S use other files: a.xlsx and c.xlsx. This workbook also links to another file: b.xlsx')
})

test('cuts the query from web addresses only, and drops empty names', async () => {
  const links = external(['https://x.example/dir/Book.xlsx?web=1#top', 'C:\\dir\\Item #2.xlsx', 'https://x.example/folder/'])
  expect(things(await open([{ name: 'S', cells: { A1: v(1) } }], links), 'external')[0]!.title).toBe('This workbook links to other files: Book.xlsx and Item #2.xlsx')
})

test('array formulas around a typed number do not make it typed over', async () => {
  const cell = (col: string) => (col === 'D' ? '<c r="D1"><v>5</v></c>' : `<c r="${col}1"><f t="array" ref="${col}1">${col}9+1</f><v>1</v></c>`)
  const book = await open([{ name: 'S', xml: `<sheetData><row r="1">${[...'ABCDEFG'].map(cell).join('')}</row></sheetData>` }])
  expect(found(book, 'typed-over')).toEqual([])
})

test('a link without a target has no name', async () => {
  const links = external(['a.xlsx'])
  delete links.parts['xl/externalLinks/_rels/externalLink1.xml.rels']
  expect(things(await open([{ name: 'S', cells: { A1: v(1) } }], links), 'external')[0]!.title).toBe('This workbook links to another file')
})

test('counts more than one typed number, and cells on more than one sheet', async () => {
  const two = { ...doubled([1, 2, 3, 5, 6, 7, 9, 10, 11]), B4: v(99), B8: v(98) }
  const sheets: FixtureSheet[] = [{ name: 'A', cells: { ...two, D1: f('[1]Sheet1!A1') } }, { name: 'B', cells: { A1: f('[1]Sheet1!A1') } }]
  const book = await open(sheets, external(['a.xlsx']))
  expect(things(book, 'typed-over')[0]!.title).toBe('2 typed numbers on sheet A sit where the cells around them use a formula')
  expect(things(book, 'external')[0]!.title).toBe('2 cells on sheets A and B use another file: a.xlsx')
})

test('a big book says at least, because it keeps only some cells', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => i + 1).filter((r) => r !== 8 && r !== 16)
  const cells = { ...doubled(rows), B8: v(99), B16: v(98), D1: f('[1]Sheet1!A1') }
  const book = await open([{ name: 'S', cells }], external(['a.xlsx']), 10)
  expect(book.big).toBe(true)
  expect(things(book, 'typed-over')[0]!.title).toBe('At least 2 typed numbers on sheet S sit where the cells around them use a formula')
  expect(things(book, 'external')[0]!.title).toBe('At least 1 cell on sheet S uses another file: a.xlsx')
})

test('a # belongs to the file name unless it stands directly after the file type', async () => {
  const links = external(['https://x.example/D/Budget #2.xlsx?web=1', 'https://x.example/D/Plan #3.CSV#top'])
  expect(things(await open([{ name: 'S', cells: { A1: v(1) } }], links), 'external')[0]!.title).toBe('This workbook links to other files: Budget #2.xlsx and Plan #3.CSV')
})

test('cuts the query after a web page and after a template', async () => {
  const links = external(['https://x.example/_layouts/15/Doc.aspx?file=Book.xlsx&amp;action=default', 'https://x.example/A.xltx?web=1', 'https://x.example/B.xltm#top'])
  expect(things(await open([{ name: 'S', cells: { A1: v(1) } }], links), 'external')[0]!.title).toBe('This workbook links to other files: Doc.aspx, A.xltx and B.xltm')
})

// Why, what to do, and sheets that stand alone

/** With the graph, as the worker asks. */
const checks = (book: RawBook, kind: string) => findThings(book, new Map(), {}, buildGraph(book)).filter((t) => t.kind === kind)

test('says why each error shows, by its code', async () => {
  const why = async (error: string) => (checks(await open([{ name: 'S', cells: { A1: v({ error }) } }]), 'error')[0]!.why)
  expect(await why('#DIV/0!')).toBe('The formula divides by zero or by an empty cell.')
  expect(await why('#REF!')).toBe('The formula points to a cell that no longer exists.')
  expect(await why('#NAME?')).toBe('The formula uses a name Excel does not know.')
  expect(await why('#VALUE!')).toBe('The formula got a kind of value it cannot use, such as text in place of a number.')
  expect(await why('#N/A')).toBe('Usually a lookup that did not find what it looked for.')
  expect(await why('#NUM!')).toBe('The formula got a number it cannot use, or has no answer.')
  expect(await why('#NULL!')).toBe('The formula joins two blocks that do not overlap.')
  expect(await why('#SPILL!')).toBe('Excel could not work these cells out.')
  expect(checks(await open([{ name: 'S', cells: { A1: v(na), A2: v(div) } }]), 'error')[0]!.why).toBe('Excel could not work these cells out.')
})

test('says what to do about errors by whether a formula reads them', async () => {
  const act = async (cells: Cells, maxCells?: number) => checks(await open([{ name: 'S', cells }], undefined, maxCells), 'error')[0]!.act
  expect(await act({ A1: f('1/0', div) })).toBe('No other cell uses it, so no result is affected.')
  expect(await act({ A1: f('1/0', div), B1: f('A1', div) })).toBe('Open the first one and see what it uses.')
  expect(await act({ A1: v(div), B1: f('A1+1', 1) })).toBe('Other cells use it, so see what depends on it.')
  // INDIRECT can read a cell that no reference shows, so neither is said.
  expect(await act({ A1: f('1/0', div), B1: f('INDIRECT("A1")', 1) })).toBe('Open the first one and see what it uses.')
  // A big book does not keep every formula.
  expect(await act({ A1: f('1/0', div), B1: v(1), C1: v(2) }, 2)).toBe('Open the first one and see what it uses.')
})

/** `Out` reads `In`, and the others are linked to neither. */
const linked = (...others: FixtureSheet[]): FixtureSheet[] => [{ name: 'In', cells: { A1: v(1) } }, { name: 'Out', cells: { A1: f('In!A1', 1) } }, ...others]

test('names the sheets that no formula links to the others', async () => {
  expect(checks(await open(linked({ name: 'Old', cells: { A1: v(2) } })), 'alone')).toEqual([
    {
      id: '["alone","Old",1,1]',
      kind: 'alone',
      refs: [{ sheet: 'Old', row: 1, col: 1 }],
      sheet: 'Old',
      title: 'The sheet Old is not linked to the others',
      why: 'No formula connects it to another sheet, so changing it does not change a result elsewhere.',
      act: 'Ask whether it is still needed.',
    },
  ])
  const two = checks(await open(linked({ name: 'Old', cells: { A1: v(2) } }, { name: 'Older', cells: { A1: v(2), B1: f('A1', 2) } })), 'alone')
  expect(two.map((t) => [t.title, t.sheet])).toEqual([['2 sheets are not linked to the others: Old and Older', 'Old']])
})

test('a sheet is only called unlinked when that is clear', async () => {
  const alone = async (sheets: FixtureSheet[], extras?: FixtureExtras, maxCells?: number) => checks(await open(sheets, extras, maxCells), 'alone').length
  const old = { name: 'Old', cells: { A1: v(2) } }
  // Nothing is linked at all.
  expect(await alone([{ name: 'In', cells: { A1: v(1) } }, old])).toBe(0)
  // It holds no number.
  expect(await alone(linked({ name: 'Notes', cells: { A1: v('Hello') } }))).toBe(0)
  // A chart, a rule or a list of choices names it.
  const rule = '<sheetData/><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>Old!$A$1:$A$2</formula1></dataValidation></dataValidations>'
  expect(await alone(linked(old, { name: 'Form', xml: rule }))).toBe(0)
  for (const formula of ['INDIRECT("Old!A1")', 'OFFSET(A1,0,0)']) expect(await alone([...linked(old), { name: 'More', cells: { A1: f(formula, 2), B1: f('In!A1', 1) } }])).toBe(0)
  expect(await alone(linked(old), undefined, 1)).toBe(0)
  // Without the graph it cannot be told whether a formula finds its cells by itself.
  expect(findThings(await open(linked(old)), new Map()).filter((t) => t.kind === 'alone')).toEqual([])
  expect(await alone(linked(old))).toBe(1)
})

/** A sheet with a list of choices in B1 and a number in A1. */
const choices = (name: string, from: string): FixtureSheet => ({ name, xml: `<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>${from}</formula1></dataValidation></dataValidations>` })
const colours = (name: string, formula: string): FixtureSheet => ({ name, xml: `<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><conditionalFormatting sqref="A1"><cfRule type="expression"><formula>${formula}</formula></cfRule></conditionalFormatting>` })

test('a sheet whose list of choices, colours or chart read another sheet is not called unlinked, and neither is the other', async () => {
  const old = { name: 'Choices', cells: { A1: v(2) } }
  for (const holder of [choices('Order', 'Choices!$A$1:$A$2'), colours('Order', 'A1&gt;Choices!$A$1')]) {
    const book = await open(linked(old, holder))
    expect(checks(book, 'alone')).toEqual([])
    expect([...namedSheets(book)].sort()).toEqual(['Choices', 'Order'])
  }
  const chart = await open(linked(old, { name: 'Order', cells: { A1: v(1) } }), {
    parts: {
      'xl/worksheets/_rels/sheet4.xml.rels': rels(rel('rId1', 'drawing', '../drawings/drawing1.xml')),
      'xl/drawings/drawing1.xml': '<wsDr/>',
      'xl/drawings/_rels/drawing1.xml.rels': rels(rel('rId1', 'chart', '../charts/chart1.xml')),
      'xl/charts/chart1.xml': '<chartSpace><f>Choices!$A$1:$A$2</f></chartSpace>',
    },
  })
  expect(checks(chart, 'alone')).toEqual([])
})

test('a sheet that only its own list or colours read is still called unlinked', async () => {
  for (const own of [choices('Old', '$A$1:$A$2'), choices('Old', 'Old!$A$1:$A$2'), colours('Old', 'A1&gt;1')]) {
    const book = await open(linked(own))
    expect([...namedSheets(book)]).toEqual([])
    expect(checks(book, 'alone').map((t) => t.title)).toEqual(['The sheet Old is not linked to the others'])
  }
})

/** A drawing on the sheet in `n`th place, and what the drawing links to. */
const drawn = (n: number, links: string) => ({
  [`xl/worksheets/_rels/sheet${n}.xml.rels`]: rels(rel('rId1', 'drawing', '../drawings/drawing1.xml')),
  'xl/drawings/drawing1.xml': '<wsDr/>',
  'xl/drawings/_rels/drawing1.xml.rels': links,
})

test('a drawing whose links cannot be read is skipped, and its sheet gets the careful words', async () => {
  const sheets = linked({ name: 'Old', cells: { A1: v(2) } }, { name: 'Other', cells: { A1: v(3) } })
  const book = await open(sheets, { parts: drawn(3, '<Relationships><Relationship') })
  expect([...namedSheets(book)]).toEqual(['Old'])
  expect(checks(book, 'alone').map((t) => t.title)).toEqual(['The sheet Other is not linked to the others'])
})

test('a chart or a pivot table whose sheet is not found makes every sheet get the careful words', async () => {
  const sheets = linked({ name: 'Old', cells: { A1: v(2) } })
  const chart = { 'xl/charts/chart1.xml': '<chartSpace><f>Old!$A$1</f></chartSpace>' }
  const pivot = { 'xl/pivotCache/pivotCacheDefinition1.xml': '<pivotCacheDefinition><cacheSource><worksheetSource ref="A1" sheet="Old"/></cacheSource></pivotCacheDefinition>' }
  for (const parts of [chart, pivot, { ...drawn(3, '<Relationships><Relationship'), ...chart }]) {
    const book = await open(sheets, { parts })
    expect([...namedSheets(book)].sort()).toEqual(sheets.map((s) => s.name).sort())
    expect(checks(book, 'alone')).toEqual([])
  }
})

test('a list of choices, a colour or a name that picks its cells hides links as a formula does', async () => {
  const looks = async (sheet: FixtureSheet, extras?: FixtureExtras, maxCells?: number) => {
    const book = await open(linked({ name: 'Old', cells: { A1: v(2) } }, sheet), extras, maxCells)
    return [looksUpCells(book, book.big ? undefined : buildGraph(book)), checks(book, 'alone').length]
  }
  const plain = { name: 'More', cells: { A1: v('x') } }
  const named = (ref: string) => ({ book: `<definedNames><definedName name="Picked">${ref}</definedName></definedNames>` })
  expect(await looks(choices('More', 'INDIRECT($A$1)'))).toEqual([true, 0])
  expect(await looks(colours('More', 'OFFSET(A1,1,0)&gt;1'))).toEqual([true, 0])
  expect(await looks(plain, named('OFFSET(Old!$A$1,0,0,2)'))).toEqual([true, 0])
  expect(await looks(choices('More', 'INDIRECT($A$1)'), undefined, 1)).toEqual([true, 0])
  expect(await looks(plain, named('Old!$A$1'))).toEqual([false, 1])
  expect(await looks(choices('More', '"INDIRECT(A1),OFFSET"'))).toEqual([false, 1])
})

test('a check says when it has not all its cells, and why', async () => {
  const rows = (count: number, cell: FixtureCell) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`A${i + 1}`, cell]))
  const some = async (count: number, maxCells?: number) => things(await open([{ name: 'S', cells: rows(count, v(na)) }], undefined, maxCells), 'error').map((t) => [t.refs.length, t.some])
  expect(await some(100)).toEqual([[100, undefined]])
  expect(await some(101)).toEqual([[100, 'first']])
  expect(await some(60, 10)).toEqual([[50, 'rows']])
  // A big book whose errors all stand in the first rows.
  const top = await open([{ name: 'S', cells: { ...rows(60, v(1)), A2: v(na) } }], undefined, 10)
  expect(things(top, 'error').map((t) => [t.refs.length, t.some])).toEqual([[1, undefined]])
  const typed = await open([{ name: 'S', cells: { ...doubled(Array.from({ length: 60 }, (_, i) => i + 1)), B8: v(99), D1: f('[1]Sheet1!A1') } }], external(['a.xlsx']), 10)
  expect(findThings(typed, new Map()).map((t) => [t.kind, t.some])).toEqual([['typed-over', 'rows'], ['external', 'rows']])
})

test('the id of a check does not depend on its words', async () => {
  const book = await open([{ name: 'Calc', cells: { ...doubled([1, 2, 3, 5, 6, 7]), A4: v('Rent'), B4: v(99) } }], external(['a.xlsx']))
  const ids = (corrections: Record<string, string>) => findThings(book, new Map(), corrections).map((t) => t.id)
  expect(ids({ '["Calc",4,2]': 'Other name' })).toEqual(ids({}))
  expect(ids({})).toEqual(['["typed-over","Calc",4,2]', '["external"]'])
})

test('an error code that names something every object has is an error like any other', async () => {
  for (const error of ['constructor', '__proto__', 'toString']) {
    const [thing] = checks(await open([{ name: 'S', cells: { A1: v({ error }) } }]), 'error')
    expect([error, thing!.why]).toEqual([error, 'Excel could not work these cells out.'])
    expect(() => structuredClone(thing)).not.toThrow()
  }
})

test('two sheets with errors below the rows a big book kept have ids of their own', async () => {
  const cells = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`A${i + 1}`, v(i < 55 ? i : na)]))
  const book = await open([{ name: 'One', cells }, { name: 'Two', cells }], undefined, 10)
  expect(things(book, 'error').map((t) => [t.id, t.sheet, t.refs])).toEqual([
    ['["error","One"]', 'One', []],
    ['["error","Two"]', 'Two', []],
  ])
})

test('each cell of a check about several has words of its own', async () => {
  const book = await open([{ name: 'S', cells: { A1: f('1/0', div), A2: f('NA()', na), A3: v(div), B3: f('A3', 1) } }], external(['a.xlsx']))
  const one = (book: RawBook, thing: ReturnType<typeof findThings>[number], i: number, unseen = false) => wordsOfOne(book, thing, thing.refs[i]!, buildGraph(book), unseen)
  const [thing] = checks(book, 'error')
  expect([0, 1, 2].map((i) => one(book, thing!, i))).toEqual([
    { why: 'The formula divides by zero or by an empty cell.', act: 'No other cell uses it, so no result is affected.' },
    { why: 'Usually a lookup that did not find what it looked for.', act: 'No other cell uses it, so no result is affected.' },
    { why: 'The formula divides by zero or by an empty cell.', act: 'Other cells use it, so see what depends on it.' },
  ])
  // Where a link can be missing, it is not said whether a cell uses it.
  expect(one(book, thing!, 0, true).act).toBe('See what it uses.')
  const trust = new Map<string, Trust>([1, 2].map((row) => [key({ sheet: 'S', row, col: 1 }), 'mismatch']))
  const two = things(book, 'unmatched', trust)[0]!
  expect(one(book, two, 1).why).toBe('We worked it out ourselves and could not get the same result. You see the one from Excel.')
  const reads = await open([{ name: 'S', cells: { A1: f('[1]Sheet1!A1'), A2: f('[1]Sheet1!A2') } }], external(['a.xlsx']))
  expect(one(reads, checks(reads, 'external')[0]!, 0)).toEqual({ why: 'It uses another file. If that file changes or moves, this number can be out of date.', act: 'Ask for the other file, or check that the number is current.' })
})

test('spaces at the ends of a sheet name do not show in the words', async () => {
  const book = await open([{ name: 'C3a ', cells: { A1: v(na) }, state: 'hidden' }, { name: ' C3b', cells: { A1: v(1) }, state: 'hidden' }])
  expect(findThings(book, new Map()).map((t) => t.title)).toEqual(['1 cell on sheet C3a shows the error #N/A', '2 sheets are hidden: C3a and C3b'])
})

test('a big book is searched for formulas that pick their cells by an example of each kind', async () => {
  const rows = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`A${i + 1}`, v(i)]))
  const seen = async (formula: string) => {
    const book = await open([{ name: 'S', cells: { ...rows, B60: f(formula) } }], undefined, 10)
    // The formula stands below the rows that were kept.
    expect([book.big, book.sheets[0]!.cells.some((c) => c.formula !== undefined)]).toEqual([true, false])
    return looksUpCells(book, undefined)
  }
  expect(await seen('OFFSET(A1,1,0)')).toBe(true)
  expect(await seen('INDIRECT("A1")')).toBe(true)
  expect(await seen('A1+1')).toBe(false)
})

test('a drawing that links to a chart that is not there makes its sheet get the careful words', async () => {
  const sheets = linked({ name: 'Old', cells: { A1: v(2) } }, { name: 'Other', cells: { A1: v(3) } })
  for (const type of ['chart', 'chartEx']) {
    const book = await open(sheets, { parts: drawn(3, rels(rel('rId1', type, '../charts/chart1.xml'))) })
    expect([...namedSheets(book)]).toEqual(['Old'])
  }
})

test('speaks of several unlinked sheets in the plural', async () => {
  const book = await open(linked({ name: 'Old', cells: { A1: v(2) } }, { name: 'Other', cells: { A1: v(3) } }))
  expect(checks(book, 'alone').map((t) => [t.why, t.act])).toEqual([['No formula connects them to another sheet, so changing them does not change a result elsewhere.', 'Ask whether they are still needed.']])
})
