import { expect, test } from 'vitest'
import { readBook, readRows } from '../../src/package/read'
import type { RawBook, RawCell } from '../../src/types'
import { MAIN, makeXlsx, rel, rels, type FixtureExtras, type FixtureSheet } from '../fixtures/make'

const blob = (...parts: BlobPart[]) => new Blob(parts)
const utf16 = (s: string) => new Uint8Array([...s].flatMap((c) => [c.charCodeAt(0), 0]))
const OLE = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])

async function open(sheets: FixtureSheet[], extras?: FixtureExtras, options?: Parameters<typeof readBook>[1]): Promise<RawBook> {
  const result = await readBook(blob(makeXlsx(sheets, extras)), options)
  if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
  return result.book
}
async function refusal(file: Blob) {
  const result = await readBook(file)
  return result.ok ? 'opened' : result.refusal.code
}
const at = (cells: RawCell[], row: number, col: number) => cells.find((c) => c.row === row && c.col === col)
const sheetData = (rows: string) => `<sheetData>${rows}</sheetData>`
const row = (r: number, cells: string) => `<row r="${r}">${cells}</row>`
const simple = () => makeXlsx([{ name: 'S', cells: { A1: { value: 1 } } }])

/** Overwrites a 32-bit field in every central directory entry. */
function patchDirectory(bytes: Uint8Array, field: number, value: number) {
  const out = bytes.slice()
  const view = new DataView(out.buffer)
  for (let i = 0; i < out.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + field, value, true)
  return out
}

// Refusals

test('refuses files that are not Excel workbooks, with a reason and a next step', async () => {
  const result = await readBook(blob('name,amount\nA,1\n'))
  expect(result).toMatchObject({ ok: false, refusal: { code: 'not-excel', message: expect.stringMatching(/\.$/), next: expect.stringMatching(/\.$/) } })
  expect(await refusal(blob())).toBe('not-excel')
  expect(await refusal(blob(makeXlsx([], { parts: { '[Content_Types].xml': '<Types/>', '_rels/.rels': rels(rel('r', 'officeDocument', 'word/document.xml')), 'word/document.xml': '<document/>' } })))).toBe('not-excel')
})

test('tells a password from the old .xls format', async () => {
  expect(await refusal(blob(OLE, new Uint8Array(3000), utf16('EncryptedPackage'), new Uint8Array(3000)))).toBe('password')
  expect(await refusal(blob(OLE, new Uint8Array(3000), utf16('Workbook')))).toBe('old-format')
})

test('finds the password marker when it falls across a read boundary', async () => {
  expect(await refusal(blob(OLE, new Uint8Array(1024 * 1024 - 8 - 5), utf16('EncryptedPackage')))).toBe('password')
})

test('refuses the binary .xlsb format', async () => {
  const file = makeXlsx([{ name: 'S' }], { parts: { '_rels/.rels': rels(rel('r', 'officeDocument', 'xl/workbook.bin')), 'xl/workbook.bin': 'x' } })
  expect(await refusal(blob(file))).toBe('old-format')
})

test('refuses damaged files', async () => {
  const file = simple()
  expect(await refusal(blob(file.slice(0, file.length / 2)))).toBe('damaged')
  expect(await refusal(blob(makeXlsx([{ name: 'S', xml: '<sheetData><row>' }])))).toBe('damaged')
  expect(await refusal(blob(makeXlsx([{ name: 'S' }], { parts: { 'xl/workbook.xml': `<!DOCTYPE x [<!ENTITY a "b">]><workbook xmlns="${MAIN}"/>` } })))).toBe('damaged')
  expect(await refusal(blob(makeXlsx([{ name: 'S', xml: '<a>'.repeat(5000) + '</a>'.repeat(5000) }])))).toBe('damaged')
})

test('refuses a part that unpacks to a different size than the zip declares', async () => {
  expect(await refusal(blob(patchDirectory(simple(), 24, 5)))).toBe('damaged')
})

test('refuses 5 GB unpacked from the declared sizes alone', async () => {
  const file = patchDirectory(simple(), 24, 1_000_000_000)
  const started = performance.now()
  expect(await refusal(blob(file))).toBe('too-big')
  expect(performance.now() - started).toBeLessThan(500)
})

test('refuses more than 10,000 parts', async () => {
  const parts = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`x/${i}`, '']))
  expect(await refusal(blob(makeXlsx([{ name: 'S' }], { parts })))).toBe('too-big')
})

test('refuses a file with a changed byte instead of showing a wrong number', async () => {
  const file = makeXlsx([{ name: 'S', cells: { A1: { value: 1234567 } } }], { store: true })
  expect(await refusal(blob(file))).toBe('opened')
  const at = new TextDecoder('latin1').decode(file).indexOf('<v>1234567')
  file[at + 3] = 57
  expect(await refusal(blob(file))).toBe('damaged')
})

test('refuses changed shared texts, also those no cell uses', async () => {
  const xml = sheetData(row(1, '<c r="A1" t="s"><v>0</v></c>'))
  const parts = { 'xl/sharedStrings.xml': `<sst xmlns="${MAIN}">${Array.from({ length: 20_000 }, (_, i) => `<si><t>text ${i}</t></si>`).join('')}</sst>` }
  const file = makeXlsx([{ name: 'S', xml }], { store: true, rels: rel('ss', 'sharedStrings', 'sharedStrings.xml'), parts })
  expect(await refusal(blob(file))).toBe('opened')
  const at = new TextDecoder('latin1').decode(file).indexOf('text 0<')
  file[at] = 84
  expect(await refusal(blob(file))).toBe('damaged')
})

test('refuses two sheets that share one part or one name', async () => {
  const relations = rels(rel('rId1', 'worksheet', 'worksheets/sheet1.xml') + rel('rId2', 'worksheet', 'worksheets/sheet1.xml'))
  expect(await refusal(blob(makeXlsx([{ name: 'S' }, { name: 'T' }], { parts: { 'xl/_rels/workbook.xml.rels': relations } })))).toBe('damaged')
  expect(await refusal(blob(makeXlsx([{ name: 'S' }, { name: 's' }])))).toBe('damaged')
})

/** Moves the sizes, offsets and directory position into zip64 fields, as some programs always do. */
function toZip64(file: Uint8Array) {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const end = file.length - 22
  const count = v.getUint16(end + 10, true)
  const start = v.getUint32(end + 16, true)
  const out = [...file.subarray(0, start)]
  const u16 = (n: number) => [n & 255, (n >> 8) & 255]
  const u32 = (n: number) => [...u16(n & 65535), ...u16(n >>> 16)]
  const u64 = (n: number) => [...u32(n), 0, 0, 0, 0]
  for (let i = start, n = 0; n < count; n++) {
    const name = v.getUint16(i + 28, true)
    const extra = v.getUint16(i + 30, true)
    const full = [255, 255, 255, 255]
    out.push(...file.subarray(i, i + 20), ...full, ...full, ...u16(name), ...u16(28), ...u16(0), ...file.subarray(i + 34, i + 42), ...full, ...file.subarray(i + 46, i + 46 + name))
    out.push(...u16(1), ...u16(24), ...u64(v.getUint32(i + 24, true)), ...u64(v.getUint32(i + 20, true)), ...u64(v.getUint32(i + 42, true)))
    i += 46 + name + extra + v.getUint16(i + 32, true)
  }
  const size = out.length - start
  const record = out.length
  out.push(0x50, 0x4b, 6, 6, ...u64(44), ...u16(45), ...u16(45), ...u32(0), ...u32(0), ...u64(count), ...u64(count), ...u64(size), ...u64(start))
  out.push(0x50, 0x4b, 6, 7, ...u32(0), ...u64(record), ...u32(1))
  out.push(0x50, 0x4b, 5, 6, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0)
  return new Uint8Array(out)
}

test('reads zip64 files', async () => {
  const result = await readBook(blob(toZip64(simple())))
  expect(result.ok && result.book.sheets[0]!.cells).toEqual([{ row: 1, col: 1, value: 1 }])
})

// Values

test('reads every kind of value exactly', async () => {
  const book = await open([
    {
      name: 'হিসাব খাতা',
      xml: sheetData(
        row(1, '<c r="A1"><v>1.5</v></c><c r="B1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="b"><v>1</v></c>') +
          row(2, '<c r="A2" t="e"><v>#N/A</v></c><c r="B2" t="s"><v>2</v></c><c r="C2" t="inlineStr"><is><t>in </t></is></c><c r="D2" s="1"/>') +
          row(3, '<c r="A3"><f>1+1</f></c><c r="B3" t="str"><f>""</f><v></v></c><c r="C3"><f>A1</f><v/></c><c r="D3" t="d"><v>2024-01-02T12:00:00</v></c>'),
      ),
    },
  ], {
    rels: rel('ss', 'sharedStrings', 'sharedStrings.xml'),
    parts: { 'xl/sharedStrings.xml': `<sst xmlns="${MAIN}"><si><t>বাংলা লেখা</t></si><si><r><t xml:space="preserve">rich </t></r><r><t>text</t></r><rPh sb="0" eb="1"><t>NO</t></rPh></si><si><t>#N/A_x000A_x</t></si></sst>` },
  })
  const [sheet] = book.sheets
  expect(sheet!.name).toBe('হিসাব খাতা')
  expect(sheet!.cells.map((c) => c.value)).toEqual([1.5, 'বাংলা লেখা', 'rich text', true, { error: '#N/A' }, '#N/A\nx', 'in ', undefined, '', undefined, 45293.5])
  expect(at(sheet!.cells, 3, 1)).toMatchObject({ formula: '1+1' })
  expect(book).toMatchObject({ big: false, cellCount: 11, date1904: false, hasMacros: false })
  expect(sheet).toMatchObject({ rowCount: 3, colCount: 4 })
})

test('reads the ways other programs store errors and booleans', async () => {
  const xml = sheetData(row(1, '<c r="A1" t="str"><f>1/0</f><v>#DIV/0!</v></c><c r="B1" t="str"><v>#DIV/0!</v></c><c r="C1" t="str"><f>"#1"</f><v>#1</v></c><c r="D1" t="b"><v>TRUE</v></c>'))
  const book = await open([{ name: 'S', xml }])
  expect(book.sheets[0]!.cells.map((c) => c.value)).toEqual([{ error: '#DIV/0!' }, '#DIV/0!', '#1', true])
})

test('a text result that looks like an error stays text', async () => {
  const cells = '<c r="A1" t="str"><f>IF(TRUE,"#N/A","")</f><v>#N/A</v></c><c r="B1" t="str"><f>A1</f><v>#N/A</v></c>'
  const xml = sheetData(row(1, cells))
  const values = async (extras?: FixtureExtras) => (await open([{ name: 'S', xml }], extras)).sheets[0]!.cells.map((c) => c.value)
  expect(await values({ parts: { 'docProps/app.xml': '<Properties><Application>Microsoft Excel</Application></Properties>' } })).toEqual(['#N/A', '#N/A'])
  expect(await values()).toEqual(['#N/A', { error: '#N/A' }])
})

test('places cells that carry no address', async () => {
  const book = await open([{ name: 'S', xml: sheetData('<row><c><v>1</v></c><c><v>2</v></c></row><row r="5"><c r="C5"><v>3</v></c><c><v>4</v></c></row><row><c><v>5</v></c></row>') }])
  expect(book.sheets[0]!.cells.map((c) => [c.row, c.col, c.value])).toEqual([[1, 1, 1], [1, 2, 2], [5, 3, 3], [5, 4, 4], [6, 1, 5]])
})

test('reads number formats, built in and custom', async () => {
  const styles = `<styleSheet xmlns="${MAIN}"><numFmts><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="44"/></cellXfs></styleSheet>`
  const xml = sheetData(row(1, '<c r="A1"><v>1</v></c><c r="B1" s="1"><v>2</v></c><c r="C1" s="2"><v>3</v></c><c r="D1" s="3"><v>4</v></c>'))
  const book = await open([{ name: 'S', xml }], { rels: rel('st', 'styles', '/xl/styles.xml'), parts: { 'xl/styles.xml': styles } })
  expect(book.sheets[0]!.cells.map((c) => c.numFmt)).toEqual([undefined, 'm/d/yyyy', '0.0%', '#,##0.00 ;(#,##0.00);"-"'])
  expect(book.sheets[0]!.columns.map((c) => c.numFmt)).toEqual([undefined, 'm/d/yyyy', '0.0%', '#,##0.00 ;(#,##0.00);"-"'])
})

test('reads files written with prefixed XML names', async () => {
  const x = (s: string) => s.replace(/<(\/?)(\w)/g, '<$1x:$2')
  const book = await open([{ name: 'S' }], { parts: { 'xl/worksheets/sheet1.xml': x('<worksheet xmlns:x="' + MAIN + '"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>') } })
  expect(book.sheets[0]!.cells[0]!.value).toBe('ok')
})

// Formulas

test('spreads shared formulas and marks results of array formulas and data tables', async () => {
  const book = await open([{
    name: 'S',
    xml: sheetData(
      row(1, '<c r="B1"><f t="shared" ref="B1:B3" si="0">A1*$D$1</f><v>1</v></c><c r="E1"><f t="array" ref="E1:E2">A1:A2</f><v>1</v></c><c r="G1"><f t="dataTable" ref="G1:H2" dt2D="1" dtr="1" r1="A1" r2="A2"/><v>7</v></c><c r="H1"><v>8</v></c><c r="I1"><v>9</v></c>') +
        row(2, '<c r="B2"><f t="shared" si="0"/><v>2</v></c><c r="E2"><v>2</v></c><c r="G2"><v>10</v></c>') +
        row(3, '<c r="B3"><f t="shared" si="0"/><v>3</v></c><c r="E3"><v>3</v></c>'),
    ),
  }])
  const { cells, dataTables, columns } = book.sheets[0]!
  expect([1, 2, 3].map((r) => at(cells, r, 2)!.formula)).toEqual(['A1*$D$1', 'A2*$D$1', 'A3*$D$1'])
  expect([1, 2, 3].map((r) => at(cells, r, 5)!.arrayRef)).toEqual(['E1:E2', 'E1:E2', undefined])
  expect(at(cells, 2, 5)!.formula).toBeUndefined()
  expect(dataTables).toEqual(['G1:H2'])
  expect([at(cells, 1, 7), at(cells, 1, 8), at(cells, 2, 7), at(cells, 1, 9)].map((c) => c!.arrayRef)).toEqual(['G1:H2', 'G1:H2', 'G1:H2', undefined])
  expect(at(cells, 1, 7)!.formula).toBeUndefined()
  expect(columns.find((c) => c.col === 2)!.formulas).toEqual([{ pattern: expect.any(String), example: 'A1*$D$1', at: { sheet: 'S', row: 1, col: 2 }, count: 3 }])
})

// Structure

test('reads hidden sheets, names, merges, tables, 1904 dates, links and macros', async () => {
  const book = await open([
    { name: 'A', xml: `${sheetData(row(1, '<c r="A1"><v>1</v></c>'))}<mergeCells><mergeCell ref="A1:B2"/></mergeCells><tableParts><tablePart r:id="t1"/></tableParts>` },
    { name: 'B', state: 'hidden' },
    { name: 'C', state: 'veryHidden' },
  ], {
    bookPr: '<workbookPr date1904="1"/>',
    book: `<externalReferences><externalReference r:id="x1"/></externalReferences><definedNames><definedName name="Rate">A!$A$1</definedName><definedName name="Rate" localSheetId="1">B!$A$2</definedName><definedName name="_xlnm.Print_Area" localSheetId="0">A!$A$1:$B$9</definedName></definedNames><extLst><ext><x15:workbookPr chartTrackingRefBase="1"/></ext></extLst>`,
    rels: rel('x1', 'externalLink', 'externalLinks/externalLink1.xml'),
    parts: {
      'xl/worksheets/_rels/sheet1.xml.rels': rels(rel('t1', 'table', '../tables/table1.xml')),
      'xl/tables/table1.xml': `<table xmlns="${MAIN}" name="Sales" displayName="Sales" ref="A1:B4"><tableColumns><tableColumn name="Item"/><tableColumn name="Total_x000a_BDT"/></tableColumns><extLst><ext><x14:table altText="t"/></ext></extLst></table>`,
      'xl/externalLinks/externalLink1.xml': `<externalLink xmlns="${MAIN}"/>`,
      'xl/externalLinks/_rels/externalLink1.xml.rels': rels(rel('p', 'externalLinkPath', 'Prices%202024.xlsx', 'External')),
      'xl/vbaProject.bin': 'x',
    },
  })
  expect(book.sheets.map((s) => [s.name, s.hidden])).toEqual([['A', false], ['B', true], ['C', true]])
  expect(book.names).toEqual([{ name: 'Rate', ref: 'A!$A$1' }, { name: 'Rate', sheet: 'B', ref: 'B!$A$2' }])
  expect(book.sheets[0]!.merges).toEqual(['A1:B2'])
  expect(book.sheets[0]!.tables).toEqual([{ name: 'Sales', ref: 'A1:B4', columns: ['Item', 'Total\nBDT'], headerRows: 1, totalsRows: 0 }])
  expect(book).toMatchObject({ date1904: true, hasMacros: true, externalLinks: ['Prices 2024.xlsx'] })
})

test('collects ranges used by charts, validations, conditional formats and pivots, with the sheet each is on', async () => {
  const book = await open([
    {
      name: 'My data',
      xml:
        sheetData(row(1, '<c r="A1"><v>1</v></c>')) +
        '<conditionalFormatting sqref="D2:E9"><cfRule type="expression"><formula>$C2&gt;Limits!$A$1</formula></cfRule><cfRule type="dataBar"><dataBar><cfvo type="formula" val="$K$1"/></dataBar></cfRule></conditionalFormatting>' +
        '<dataValidations><dataValidation type="list" sqref="F1"><formula1>$H$1:$H$5</formula1></dataValidation><dataValidation type="list" sqref="F2"><formula1>"yes,no"</formula1></dataValidation></dataValidations>' +
        '<extLst><ext><x14:dataValidations><x14:dataValidation><x14:formula1><xm:f>Limits!$B$1:$B$3</xm:f></x14:formula1><xm:sqref>G1</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>',
    },
    { name: 'Limits' },
  ], {
    parts: {
      'xl/worksheets/_rels/sheet2.xml.rels': rels(rel('rId1', 'drawing', '../drawings/drawing1.xml')),
      'xl/drawings/drawing1.xml': '<wsDr/>',
      'xl/drawings/_rels/drawing1.xml.rels': rels(rel('rId1', 'chart', '../charts/chart1.xml')),
      'xl/charts/chart1.xml': `<c:chartSpace xmlns:c="c"><c:ser><c:val><c:numRef><c:f>'My data'!$J$1:$J$4</c:f></c:numRef></c:val></c:ser></c:chartSpace>`,
      'xl/pivotCache/pivotCacheDefinition1.xml': `<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet"><worksheetSource ref="A1:D20" sheet="My data"/></cacheSource></pivotCacheDefinition>`,
    },
  })
  // No sheet names the pivot here, so where it stands is not known.
  expect(book.otherRefs.map(({ from, ref }) => `${from ?? 'unknown'}: ${ref}`).sort()).toEqual([
    "Limits: 'My data'!$J$1:$J$4",
    "My data: 'Limits'!$A$1:$A$1",
    "My data: 'Limits'!$B$1:$B$3",
    "My data: 'My data'!$C$2:$C$9",
    "My data: 'My data'!$D$2:$E$9",
    "My data: 'My data'!$H$1:$H$5",
    "My data: 'My data'!$K$1:$K$1",
    "unknown: 'My data'!$A$1:$D$20",
  ])
})

test('summarises columns and links between sheets', async () => {
  const cells: FixtureSheet['cells'] = { A1: { value: 'Report' }, A3: { value: 'City' }, B3: { value: 'Amount' }, C3: { value: 'Double' } }
  for (let r = 4; r <= 9; r++) Object.assign(cells, { [`A${r}`]: { value: r < 8 ? 'Dhaka' : 'Khulna' }, [`B${r}`]: { value: r * 10 }, [`C${r}`]: { value: 1, formula: `B${r}*Rates!$A$1` } })
  cells.B9 = { value: { error: '#DIV/0!' } }
  const { sheets } = await open([{ name: 'Data', cells }, { name: 'Rates', cells: { A1: { value: 2 }, A2: { formula: 'SUM(Data!B4:B9)+Data!A1', value: 1 } } }])
  expect(sheets[0]!.columns).toEqual([
    { col: 1, header: 'City', filled: 8, numbers: 0, typed: 0, texts: 8, errors: 0, common: [['Dhaka', 4], ['Khulna', 2]], formulas: [] },
    { col: 2, header: 'Amount', filled: 7, numbers: 5, typed: 5, texts: 1, errors: 1, min: 40, max: 80, formulas: [] },
    { col: 3, header: 'Double', filled: 7, numbers: 6, typed: 0, texts: 1, errors: 0, min: 1, max: 1, formulas: [{ pattern: expect.any(String), example: 'B4*Rates!$A$1', at: { sheet: 'Data', row: 4, col: 3 }, count: 6 }] },
  ])
  expect(sheets.map((s) => s.sheetLinks)).toEqual([[{ to: 'Rates', count: 6 }], [{ to: 'Data', count: 1 }]])
})

test('names a column only when it is clear what its header is', async () => {
  const headers = async (rows: (string | number | null)[][], extras?: FixtureExtras, tail = '') => {
    const xml = sheetData(rows.map((cells, r) => row(r + 1, cells.map((v, c) => (v === null ? '' : typeof v === 'number' ? `<c r="${'ABCDE'[c]}${r + 1}"><v>${v}</v></c>` : `<c r="${'ABCDE'[c]}${r + 1}" t="inlineStr"><is><t>${v}</t></is></c>`)).join(''))).join('')) + tail
    return (await open([{ name: 'S', xml }], extras)).sheets[0]!.columns.map((c) => c.header)
  }
  const none = (n: number) => Array(n).fill(null)
  expect(await headers([[null, 2023, 2024, 'Note'], ['Rent', 5, 6, 'paid'], ['Food', 7, 8, 'due']])).toEqual([null, '2023', '2024', 'Note'])
  expect(await headers([['Prepared by', 'Ann'], ['City', 'Amount', 'Note'], ['Dhaka', 2000, 'x'], ['Khulna', 2010, 'y']])).toEqual(['City', 'Amount', 'Note'])
  expect(await headers([['Item', 'Amount', 'Note'], [null, 'BDT'], ['Rent', 2000], ['Food', 350]])).toEqual(['Item', 'Amount', 'Note'])
  // A form, a units row under two labels, data without labels, and numbers no label covers.
  expect(await headers([['Prepared by', 'Ann'], ['Budget', 5000], ['Tax', 300]])).toEqual(none(2))
  expect(await headers([['Item', 'Amount'], [null, 'BDT'], ['Rent', 2000], ['Food', 350]])).toEqual(none(2))
  expect(await headers([['Rent', 5, 6], ['Pay', 6, 7], ['Tax', 7, 8]])).toEqual(none(3))
  expect(await headers([['Rent', 2000, 1950], ['Pay', 6, 7], ['Tax', 7, 8]])).toEqual(none(3))
  expect(await headers([['Ann', 'Dhaka', 'x'], ['Bo', 'Khulna', 'y']])).toEqual(none(3))
  expect(await headers([['Report', 'Ann', 'Final'], ['Rent', 5, 6, 7], ['Food', 7, 8, 9]])).toEqual(none(4))
  const table = { parts: { 'xl/worksheets/_rels/sheet1.xml.rels': rels(rel('t1', 'table', '../tables/table1.xml')), 'xl/tables/table1.xml': `<table xmlns="${MAIN}" displayName="T" ref="A1:B2"><tableColumns><tableColumn name="Name"/><tableColumn name="Town"/></tableColumns></table>` } }
  expect(await headers([['Name', 'Town'], ['Bo', 'Khulna']], table, '<tableParts><tablePart r:id="t1"/></tableParts>')).toEqual(['Name', 'Town'])
})

test('counts formulas and texts beyond what it lists', async () => {
  const cells: NonNullable<FixtureSheet['cells']> = {}
  for (let r = 1; r <= 520; r++) Object.assign(cells, { [`A${r}`]: { formula: `Other!A1+${r}`, value: r }, [`B${r}`]: { value: r < 300 ? `t${r}` : 'same' } })
  const [sheet] = (await open([{ name: 'S', cells }, { name: 'Other' }])).sheets
  const [a, b] = sheet!.columns
  expect(a!.formulas).toHaveLength(501)
  expect(a!.formulas.find((f) => f.pattern === '')!.count).toBe(20)
  expect(sheet!.sheetLinks).toEqual([{ to: 'Other', count: 520 }])
  expect(b).toMatchObject({ texts: 520 })
  expect(b!.common).toBeUndefined()
})

test('takes no longer for wide sheets than for narrow ones', async () => {
  const time = async (columns: number, rows: number) => {
    let xml = ''
    for (let r = 1; r <= rows; r++) xml += row(r, Array.from({ length: columns }, (_, c) => `<c><f>${r}+${c}</f><v>2</v></c>`).join(''))
    const file = blob(makeXlsx([{ name: 'S', xml: sheetData(xml) }]))
    const started = performance.now()
    const result = await readBook(file)
    expect(result.ok && result.book.sheets[0]!.columns.length).toBe(columns)
    return performance.now() - started
  }
  const narrow = await time(400, 400)
  expect(await time(8000, 20)).toBeLessThan(narrow * 2.5)
}, 60_000)

test('the fingerprint follows the content', async () => {
  const one = await open([{ name: 'S', cells: { A1: { value: 1 } } }])
  const two = await open([{ name: 'S', cells: { A1: { value: 2 } } }])
  expect(one.fingerprint).toMatch(/^[0-9a-f]{64}$/)
  expect(two.fingerprint).not.toBe(one.fingerprint)
})

// Big files

const ROWS = 5000
/** Text in A, numbers in B, a shared formula to another sheet in C. */
function bigFile(count = ROWS) {
  let rows = ''
  for (let r = 1; r <= count; r++)
    rows += row(r, `<c r="A${r}" t="s"><v>${r}</v></c><c r="B${r}"><v>${r}</v></c><c r="C${r}"><f t="shared" si="0"${r === 1 ? ` ref="C1:C${count}">B1*Rates!$A$1</f>` : '/>'}<v>${r * 2}</v></c>`)
  const strings = `<sst xmlns="${MAIN}">${Array.from({ length: count + 1 }, (_, i) => `<si><t>item ${i}</t></si>`).join('')}</sst>`
  return blob(makeXlsx([{ name: 'Data', xml: sheetData(rows) }, { name: 'Rates', cells: { A1: { value: 2 } } }], { rels: rel('ss', 'sharedStrings', 'sharedStrings.xml'), parts: { 'xl/sharedStrings.xml': strings } }))
}

test('summarises a big workbook without keeping all of it', async () => {
  const shares: number[] = []
  const result = await readBook(bigFile(), { maxCells: 1000, onProgress: (s) => shares.push(s) })
  if (!result.ok) throw new Error('refused')
  const { book } = result
  const [data] = book.sheets
  expect(book).toMatchObject({ big: true, cellCount: 3 * ROWS + 1 })
  expect(data).toMatchObject({ rowCount: ROWS, colCount: 3, sheetLinks: [{ to: 'Rates', count: ROWS }] })
  expect(new Set(data!.cells.map((c) => c.row))).toEqual(new Set(Array.from({ length: 50 }, (_, i) => i + 1)))
  expect(at(data!.cells, 50, 1)!.value).toBe('item 50')
  expect(data!.columns[1]).toMatchObject({ filled: ROWS, numbers: ROWS, min: 1, max: ROWS })
  expect(data!.columns[2]!.formulas).toEqual([expect.objectContaining({ example: 'B1*Rates!$A$1', count: ROWS })])
  expect(shares.at(-1)).toBe(1)
  expect(shares).toEqual([...shares].sort((a, b) => a - b))
})

test('treats a workbook with a part too large for the engine as big from the start', async () => {
  const result = await readBook(bigFile(), { maxPart: 100_000 })
  if (!result.ok) throw new Error('refused')
  expect(result.book.big).toBe(true)
  expect(result.book.sheets[0]!.cells).toHaveLength(150)
  expect(result.book.sheets[0]!.columns[2]!.formulas[0]!.count).toBe(ROWS)
})

test('a shared formula spread over several columns gives each column its own example', async () => {
  const xml = sheetData(row(1, '<c r="B1"><f t="shared" si="0" ref="B1:C2">A1+1</f></c><c r="C1"><f t="shared" si="0"/></c>') + row(2, '<c r="B2"><f t="shared" si="0"/></c><c r="C2"><f t="shared" si="0"/></c>'))
  const book = await open([{ name: 'S', xml }], {}, { maxCells: 1 })
  const groups = book.sheets[0]!.columns.map((c) => c.formulas)
  expect(groups.map((g) => g.map((f) => [f.example, f.count]))).toEqual([[['A1+1', 2]], [['B1+1', 2]]])
  expect(groups[0]![0]!.pattern).toBe(groups[1]![0]!.pattern)
})

test('a workbook reads the same links and columns whether or not it is big', async () => {
  const [small, big] = await Promise.all([readBook(bigFile()), readBook(bigFile(), { maxCells: 1000 })])
  if (!small.ok || !big.ok) throw new Error('refused')
  expect(small.book.big).toBe(false)
  expect(small.book.sheets[0]!.cells).toHaveLength(3 * ROWS)
  expect(big.book.sheets.map((s) => [s.columns, s.sheetLinks])).toEqual(small.book.sheets.map((s) => [s.columns, s.sheetLinks]))
})

test('reads any rows of a big workbook again', async () => {
  const file = bigFile()
  const result = await readBook(file, { maxCells: 1000 })
  if (!result.ok) throw new Error('refused')
  const rows = await readRows(file, result.book, 'Data', 4000, 4010)
  expect(rows).toHaveLength(33)
  expect(rows.slice(0, 3)).toEqual([
    { row: 4000, col: 1, value: 'item 4000' },
    { row: 4000, col: 2, value: 4000 },
    { row: 4000, col: 3, value: 8000, formula: 'B4000*Rates!$A$1' },
  ])
})

test('stops soon after it is told to', async () => {
  const file = bigFile(60_000)
  const controller = new AbortController()
  let stopped = 0
  setTimeout(() => { stopped = performance.now(); controller.abort() }, 20)
  await expect(readBook(file, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  expect(performance.now() - stopped).toBeLessThan(200)
})

test('a small file cannot fill the memory with copies of one long shared formula', async () => {
  const long = `A1${'+B1'.repeat(2000)}`
  const count = 3000
  let rows = ''
  for (let r = 1; r <= count; r++) rows += row(r, `<c r="C${r}"><f t="shared" si="0"${r === 1 ? ` ref="C1:C${count}">${long}</f>` : '/>'}<v>1</v></c>`)
  const result = await readBook(blob(makeXlsx([{ name: 'S', xml: sheetData(rows) }])), { maxText: 1_000_000 })
  if (!result.ok) throw new Error('refused')
  expect(result.book.big).toBe(true)
  expect(result.book.sheets[0]!.cells).toHaveLength(50)
  expect(result.book.sheets[0]!.columns[0]!.formulas[0]!.count).toBe(count)
  expect(await refusal(blob(makeXlsx([{ name: 'S', cells: { A1: { formula: '1' + '+1'.repeat(20_000) } } }])))).toBe('damaged')
})

test('stops soon after it is told to, in tightly packed sheets and in other parts too', async () => {
  const sheet = makeXlsx([{ name: 'S', xml: sheetData('<row>' + '<c><v>1</v></c>'.repeat(16_000) + '</row>' + ('<row>' + '<c/>'.repeat(16_000) + '</row>').repeat(400)) }])
  const styles = makeXlsx([{ name: 'S' }], { rels: rel('st', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs>${'<xf numFmtId="9"/>'.repeat(1_500_000)}</cellXfs></styleSheet>` } })
  for (const file of [sheet, styles]) {
    const controller = new AbortController()
    // Counted from when the cancel was due: a busy reader keeps the timer itself from running.
    const due = performance.now() + 50
    setTimeout(() => controller.abort(), 50)
    await expect(readBook(blob(file), { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(performance.now() - due).toBeLessThan(200)
  }
}, 20_000)

test('stops soon after it is told to while spreading long shared formulas', async () => {
  const long = `A1${'+B1'.repeat(2000)}`
  let rows = ''
  for (let r = 1; r <= 40_000; r++) rows += row(r, `<c r="C${r}"><f t="shared" si="0"${r === 1 ? ` ref="C1:C40000">${long}</f>` : '/>'}<v>1</v></c>`)
  const file = blob(makeXlsx([{ name: 'S', xml: sheetData(rows) }]))
  const controller = new AbortController()
  const due = performance.now() + 100
  setTimeout(() => controller.abort(), 100)
  await expect(readBook(file, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  expect(performance.now() - due).toBeLessThan(200)
}, 30_000)

test('examples of long formulas count towards the memory limit too', async () => {
  let rows = ''
  for (let r = 1; r <= 20; r++) rows += row(r, Array.from({ length: 300 }, (_, c) => `<c><f t="shared" si="${r}"${c ? '/>' : ` ref="A${r}:KN${r}">A1${'+B1'.repeat(2000)}</f>`}<v>1</v></c>`).join(''))
  const result = await readBook(blob(makeXlsx([{ name: 'S', xml: sheetData(rows) }, { name: 'B1' }])), { maxText: 1_000_000 })
  if (!result.ok) throw new Error('refused')
  const { big, sheets: [sheet] } = result.book
  const formulas = sheet!.columns.flatMap((c) => c.formulas)
  expect(big).toBe(true)
  expect(formulas.reduce((n, f) => n + f.example.length, 0)).toBeLessThan(1_100_000)
  expect(formulas.reduce((n, f) => n + f.count, 0)).toBe(6000)
})

test('stops unpacking once it has the rows it was asked for', async () => {
  let rows = ''
  for (let r = 1; r <= 200_000; r++) rows += row(r, `<c r="A${r}"><v>${Math.sin(r)}</v></c>`)
  const file = blob(makeXlsx([{ name: 'S', xml: sheetData(rows) }]))
  const result = await readBook(file)
  if (!result.ok) throw new Error('refused')
  let read = 0
  const slice = file.slice.bind(file)
  file.slice = (from = 0, to = file.size) => {
    read += to - from
    return slice(from, to)
  }
  expect(await readRows(file, result.book, 'S', 1, 3)).toHaveLength(3)
  expect(file.size).toBeGreaterThan(2_500_000)
  expect(read).toBeLessThan(1_300_000)
})

test('formulas that are only counted do not use up the memory limit', async () => {
  const cells: NonNullable<FixtureSheet['cells']> = {}
  for (let r = 1; r <= 3000; r++) cells[`A${r}`] = { formula: `1+${r}`, value: 1 }
  const result = await readBook(blob(makeXlsx([{ name: 'One', cells }, { name: 'Two', cells: { A1: { formula: '1+1', value: 2 } } }])), { maxCells: 1000, maxText: 10_000 })
  expect(result.ok && result.book.sheets[1]!.cells).toHaveLength(1)
  expect(result.ok && result.book.sheets[1]!.columns[0]!.formulas[0]!.example).toBe('1+1')
})

test('a rule far longer than any formula does not hang the reader', async () => {
  const xml = `<sheetData/><dataValidations><dataValidation sqref="A1:A9"><formula1>${"'".repeat(80_000)}</formula1></dataValidation></dataValidations>`
  const started = performance.now()
  expect(await refusal(blob(makeXlsx([{ name: 'S', xml }])))).toBe('opened')
  expect(performance.now() - started).toBeLessThan(500)
})

test('says when the workbook rounds every number to what it shows', async () => {
  const rounds = async (book?: string) => (await open([{ name: 'A', cells: { A1: { value: 1 } } }], book ? { book } : {})).asShown
  expect(await rounds()).toBeUndefined()
  expect(await rounds('<calcPr calcId="1"/>')).toBeUndefined()
  expect(await rounds('<calcPr fullPrecision="1"/>')).toBeUndefined()
  expect(await rounds('<calcPr fullPrecision="0"/>')).toBe(true)
  expect(await rounds('<calcPr fullPrecision="false"/>')).toBe(true)
})
