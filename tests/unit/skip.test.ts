// readRows leaves the rows before the wanted ones away from the XML parser. It must give exactly what reading everything gives.
import { strToU8 } from 'fflate'
import { SaxesParser } from 'saxes'
import { afterEach, expect, test, vi } from 'vitest'
import { readBook, readRows } from '../../src/package/read'
import type * as Zip from '../../src/package/zip'
import { MAIN, makeXlsx, type FixtureExtras } from '../fixtures/make'

/** Where to cut the bytes of the sheet part. */
const cut = vi.hoisted(() => ({ at: undefined as undefined | ((length: number) => number[]) }))
vi.mock('../../src/package/zip', async (original) => {
  const zip = await original<typeof Zip>()
  const readPart: typeof zip.readPart = async (file, part, onBytes, onRead, signal) => {
    if (!cut.at || !part.name.startsWith('xl/worksheets/')) return zip.readPart(file, part, onBytes, onRead, signal)
    const all: number[] = []
    await zip.readPart(file, part, (bytes) => void all.push(...bytes), onRead, signal)
    const bytes = Uint8Array.from(all)
    let from = 0
    for (const to of [...cut.at(bytes.length), bytes.length]) {
      if (onBytes(bytes.subarray(from, to), to === bytes.length) === false) return
      from = to
    }
  }
  return { ...zip, readPart }
})
afterEach(() => {
  cut.at = undefined
  vi.restoreAllMocks()
})

const sheetData = (rows: string) => `<sheetData>${rows}</sheetData>`
const num = (r: number, col = 'A', value = r) => `<c r="${col}${r}"><v>${value}</v></c>`
const row = (r: number, cells = num(r)) => `<row r="${r}">${cells}</row>`
const many = (from: number, to: number, make = (r: number) => row(r)) => Array.from({ length: to - from + 1 }, (_, i) => make(from + i)).join('')

/** Opens a one-sheet book, keeping every cell, and counts the characters of the sheet that the parser is given while `readRows` runs. */
async function sheet(xml: string, extras?: FixtureExtras) {
  const file = new Blob([makeXlsx([{ name: 'S', xml }], extras)])
  const result = await readBook(file)
  if (!result.ok || result.book.big) throw new Error(`not kept whole: ${JSON.stringify(result.ok ? result.book.big : result.refusal.code)}`)
  const all = result.book.sheets[0]!.cells
  async function check(from: number, to: number) {
    const given = new Map<SaxesParser, string>()
    const write = SaxesParser.prototype.write
    const spy = vi.spyOn(SaxesParser.prototype, 'write').mockImplementation(function (this: SaxesParser, chunk) {
      given.set(this, (given.get(this) ?? '') + String(chunk ?? ''))
      return write.call(this, chunk as string)
    })
    const got = await readRows(file, result.ok ? result.book : (undefined as never), 'S', from, to)
    spy.mockRestore()
    // The reading stops at the first cell past `to`, wherever in the sheet it lies.
    const stop = all.findIndex((c) => c.row > to)
    expect(got, `rows ${from} to ${to}`).toEqual(all.slice(0, stop < 0 ? all.length : stop).filter((c) => c.row >= from))
    const parsed = [...given.values()].filter((t) => t.includes('<worksheet')).reduce((n, t) => n + t.length, 0)
    return { got, parsed }
  }
  /** The length of the whole sheet as the parser reads it: nothing can be left out before row 1. */
  const whole = async () => (await check(1, 1048576)).parsed
  return { all, check, whole }
}

const LAST = 400
/** Everything a later row can need from an earlier one, and much that looks as if it might. */
function rich() {
  const special: Record<number, string> = {
    1: row(1),
    2: row(2, '<c r="B2"><f t="shared" si="0" ref="B2:B400">A2*2</f><v>4</v></c><c r="C2"><f t="array" ref="C2:C390">A2:A390*3</f><v>6</v></c>'),
    3: row(3, '<c r="D3"><f t="dataTable" ref="D3:D380" dt2D="0" dtr="0" r1="A1"/><v>7</v></c><c r="E3"><f ref="E3:E370" t=\'array\'/><v>1</v></c>'),
    4: row(4, '<c r="F4"><f si="1" ref="F4:F400" t="shared">A4+1</f><v>5</v></c><c r="G4" t="str"><f ca="1">"a&gt;b"</f><v>a&gt;b</v></c>'),
    7: '<row r="7"/>',
    8: '<row r="8" spans="1:3" ></row >',
    9: `<row ht='15' customHeight="1" r='9'><c s="0" r='A9'><v>9</v></c><c t="inlineStr"><is><t>&lt;row r="999"&gt;</t></is></c></row>`,
    10: row(10, '<c r="A10" t="inlineStr"><is><r><rPr><b/><sz val="11"/></rPr><t xml:space="preserve">&lt;/row&gt; &lt;c r="A999"&gt; é 😀</t></r></is></c><c r="B10"><f t="shared" si="0"/><v>20</v></c>'),
  }
  const usual = (r: number) => row(r, `${num(r)}<c r="B${r}"><f t="shared" si="0"/><v>${r * 2}</v></c><c r="C${r}"><v>${r}</v></c><c r="D${r}"><v>1</v></c><c r="E${r}"><v>2</v></c><c r="F${r}"><f t="shared" si="1" /><v>${r + 1}</v></c><c r="G${r}"><f>A${r}</f><v>${r}</v></c>`)
  // Rows 21 to 29 are not there.
  return sheetData('\r\n ' + many(1, LAST, (r) => special[r] ?? (r > 20 && r < 30 ? '' : usual(r))) + '\n')
}

test('far rows are the same as when everything is read, and the rows before them are not parsed', async () => {
  const xml = rich()
  const { check } = await sheet(xml)
  for (const [from, to] of [[1, 5], [1, LAST], [2, 2], [3, 12], [20, 31], [200, 210], [369, 392], [LAST - 9, LAST], [LAST, LAST + 50], [LAST + 1, LAST + 9]] as const) await check(from, to)
  const { got, parsed } = await check(LAST - 9, LAST)
  expect(got.filter((c) => c.formula).map((c) => c.col)).toContain(2)
  expect(parsed).toBeLessThan(xml.length / 4)
  expect((await check(375, 376)).got.filter((c) => c.arrayRef).map((c) => c.arrayRef)).toEqual(['C2:C390', 'D3:D380', 'C2:C390', 'D3:D380'])
})

const PREFIXED = `<x:row xmlns:x="${MAIN}" r="50"><x:c r="A50"><x:v>50</x:v></x:c></x:row>`
/** Each has its oddity after rows that could have been skipped, and needs the present way. */
const PRESENT: Record<string, string> = {
  'a prefix on every element': `<x:sheetData xmlns:x="${MAIN}">${many(1, 80, (r) => `<x:row r="${r}"><x:c r="A${r}"><x:v>${r}</x:v></x:c></x:row>`)}</x:sheetData>`,
  'a prefix on one row': sheetData(many(1, 49) + PREFIXED + many(51, 80)),
  'a prefix on one cell': sheetData(many(1, 49) + `<row r="50"><x:c xmlns:x="${MAIN}" r="A75"><x:v>5</x:v></x:c></row>` + many(51, 80)),
  'a row without r': sheetData(many(1, 49) + '<row><c><v>50</v></c></row>' + many(51, 80)),
  'row numbers that do not rise': sheetData(many(1, 49) + row(5, num(5, 'B')) + many(50, 80)),
  'a row number twice': sheetData(many(1, 49) + row(49, num(49, 'B')) + many(50, 80)),
  'a comment between rows': sheetData(many(1, 49) + '<!-- <row r="90"> -->' + many(50, 80)),
  'a comment in a row': sheetData(many(1, 49) + row(50, '<!-- </row><row r="90"> -->' + num(50)) + many(51, 80)),
  'CDATA in a row': sheetData(many(1, 49) + row(50, '<c r="A50" t="inlineStr"><is><t><![CDATA[</row><row r="90">]]></t></is></c>') + many(51, 80)),
  'a comment before the rows': '<!-- <sheetData> -->' + sheetData(many(1, 80)),
  'a processing instruction': sheetData(many(1, 49) + '<?x </row> ?>' + many(50, 80)),
  'a cell between rows': sheetData(many(1, 49) + num(70, 'C') + many(50, 80)),
  'text between rows': sheetData(many(1, 49) + 'stray' + many(50, 80)),
  'a row inside a row': sheetData(many(1, 49) + row(50, num(50) + row(51)) + many(52, 80)),
  'a row number that is not plain digits': sheetData(many(1, 49) + `<row r=" 50">${num(50)}</row>` + many(51, 80)),
}

for (const [name, xml] of Object.entries(PRESENT))
  test(`reads in the present way with ${name}`, async () => {
    const { check, whole } = await sheet(xml)
    for (const [from, to] of [[1, 3], [40, 60], [70, 80]] as const) await check(from, to)
    expect((await check(70, 80)).parsed).toBeGreaterThanOrEqual(await whole())
  })

test('reads in the present way when the text is not UTF-8', async () => {
  const xml = `<worksheet xmlns="${MAIN}">${sheetData(many(1, 80))}</worksheet>`
  const units = [0xfeff, ...[...xml].map((c) => c.charCodeAt(0))]
  for (const little of [true, false]) {
    const bytes = new Uint8Array(units.length * 2)
    units.forEach((u, i) => new DataView(bytes.buffer).setUint16(i * 2, u, little))
    const { check, whole } = await sheet('', { parts: { 'xl/worksheets/sheet1.xml': bytes } })
    expect((await check(70, 80)).parsed).toBeGreaterThanOrEqual(await whole())
  }
  const declared = `<?xml version="1.0" encoding="us-ascii"?>${xml}`
  const { check, whole } = await sheet('', { parts: { 'xl/worksheets/sheet1.xml': strToU8(declared) } })
  expect((await check(70, 80)).parsed).toBeGreaterThanOrEqual(await whole())
})

test('a cell filed under another row is found', async () => {
  // Row 2 holds a cell of row 75, and row 3 one of row 1000, at which the reading stops.
  const { check } = await sheet(sheetData(row(1) + row(2, num(75, 'B')) + many(3, 80)))
  expect((await check(70, 80)).got).toContainEqual({ row: 75, col: 2, value: 75 })
  const stops = await sheet(sheetData(row(1) + row(2, '<c s="0" r = \'B1000\'><v>1</v></c>') + many(3, 80)))
  expect((await stops.check(70, 80)).got).toEqual([])
})

const long = (length: number) => sheetData(many(1, 9) + row(10, `<c r="A10" t="inlineStr"><is><t>${'x'.repeat(length)}</t></is></c>`) + many(11, 80))

test('a long row is left out too, and one too long to hold is read in the present way', async () => {
  const skipped = await sheet(long(1e6))
  expect((await skipped.check(70, 80)).parsed).toBeLessThan(5000)
  const held = await sheet(long(3e6))
  expect((await held.check(70, 80)).parsed).toBeGreaterThanOrEqual(await held.whole())
}, 30_000)

test('pieces can be cut anywhere, inside a tag or a character too', async () => {
  const xml = sheetData(
    row(1, '<c r="B1"><f t="shared" si="0" ref="B1:B9">A1+1</f><v>2</v></c>') + '\n<row r="2" />' + row(3, '<c r="A3" t="inlineStr"><is><t>é€😀 &lt;row </t></is></c>') + `<row r="4">${num(4)}</row \n >` + row(6, '<c r="B6"><f t="shared" si="0"/><v>7</v></c>') + row(9),
  )
  const { check } = await sheet(xml)
  const length = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${xml}</worksheet>`).length
  for (let at = 1; at < length; at++) {
    cut.at = () => [at]
    await check(5, 9)
  }
  cut.at = (n) => Array.from({ length: n - 1 }, (_, i) => i + 1)
  for (const from of [1, 3, 6, 9, 10]) await check(from, 9)
  cut.at = () => []
  expect((await check(9, 9)).parsed).toBeLessThan(length - 100)
}, 60_000)

/** A row as Google Sheets writes it: every formula is an array formula of its own cell. */
const google = (r: number, above = '') =>
  row(r, num(r) + above +
    `<c r="B${r}"><f t="array" ref="B${r}">A${r}*2</f><v>${r * 2}</v></c>` +
    `<c r="C${r}"><f ref='C${r}:D${r}' aca="false" t='array'>A${r}:B${r}</f><v>1</v></c><c r="D${r}"><v>2</v></c>` +
    `<c r="E${r}"><f ca="1">RAND()</f><v>0.5</v></c><c r="F${r}" t="str"><f aca="false" ca="false">"a&gt;b"</f><v>a&gt;b</v></c>` +
    `<c r="G${r}"><f t="array" ref="G${r}"/><v>3</v></c>`)

test('rows with array formulas of their own row are left out, under an array formula that reaches far down', async () => {
  const xml = sheetData(many(1, LAST, (r) =>
    google(r, r === 3 ? '<c r="H3"><f t="array" ref="H3:H390">A3:A390</f><v>3</v></c>' : r > 3 && r <= 390 ? `<c r="H${r}"><v>${r}</v></c>` : '')))
  const { check } = await sheet(xml)
  for (const [from, to] of [[1, 5], [2, 4], [200, 210], [388, 393], [LAST - 9, LAST]] as const) await check(from, to)
  const { got, parsed } = await check(385, 386)
  expect(got.filter((c) => c.col === 8).map((c) => c.arrayRef)).toEqual(['H3:H390', 'H3:H390'])
  expect(got.filter((c) => c.arrayRef).map((c) => c.arrayRef)).toContain('C385:D385')
  expect(parsed).toBeLessThan(xml.length / 10)
})

test('an array formula whose ref is in another row than its cell stays with the parser', async () => {
  // Rows 2 and 3 name cells far below. Without those two the sheet is ordinary.
  const xml = sheetData(many(1, 80, (r) => row(r, num(r) + num(r, 'B') +
    (r === 2 ? '<c r="C2"><f t="array" ref="B75">1</f></c>' : r === 3 ? '<c r="C3"><f t="array" ref="A70:B72">1</f></c>' : ''))))
  const { check } = await sheet(xml)
  expect((await check(70, 80)).got.filter((c) => c.arrayRef).map((c) => c.arrayRef)).toEqual(['A70:B72', 'A70:B72', 'A70:B72', 'A70:B72', 'A70:B72', 'A70:B72', 'B75'])
})

/** The one formula of every row, and whether such rows are left out. */
const FORMULAS: [string, (r: number) => string, boolean][] = [
  ['an array formula of one cell', (r) => `<f t="array" ref="A${r}">1</f>`, true],
  ['an array formula along its row', (r) => `<f t="array" ref="A${r}:C${r}">1</f>`, true],
  ['text and attributes but no t or ref', () => '<f ca="1">1</f>', true],
  ['an array formula over two rows', (r) => `<f t="array" ref="A${r}:A${r + 1}">1</f>`, false],
  ['an array formula with a ref in the next row', (r) => `<f t="array" ref="A${r + 1}">1</f>`, false],
  ['an array formula with a ref whose row only begins the same', (r) => `<f t="array" ref="A${r}0">1</f>`, false],
  ['a what-if table of one cell', (r) => `<f t="dataTable" ref="A${r}" r1="B1"/>`, false],
  ['the first cell of a shared formula', (r) => `<f t="shared" si="${r}" ref="A${r}">1</f>`, false],
  ['the first cell of a shared formula without ref', (r) => `<f t="shared" si="${r}">1</f>`, false],
  ['a ref without t', (r) => `<f ref="A${r}">1</f>`, false],
]

for (const [name, formula, leftOut] of FORMULAS)
  test(`a row with ${name} ${leftOut ? 'is left out' : 'is parsed'}`, async () => {
    const xml = sheetData(many(1, 80, (r) => row(r, `<c r="A${r}">${formula(r)}<v>${r}</v></c>`)))
    const { check, whole } = await sheet(xml)
    const { parsed } = await check(70, 80)
    if (leftOut) expect(parsed).toBeLessThan(xml.length / 2)
    else expect(parsed).toBeGreaterThanOrEqual(await whole())
  })

test('a long row of long formulas that cannot be left out is decided quickly', async () => {
  const text = `SUM(${'A1:B2&gt;0,'.repeat(12)}'a b'!C3)`
  // Only the very last tag keeps the row: the whole of it is tried first. The second row ends in a ref that is not its own.
  const cells = (r: number, last: string) => Array.from({ length: 6000 }, () => `<c r="B${r}" s="0"><f aca="false" t="array" ref="B${r}">${text}</f><v>1</v></c>`).join('') + last
  const xml = sheetData(row(1, cells(1, '<c r="C999"/>')) + row(2, cells(2, `<c r="C2"><f t="array" ${Array.from({ length: 5000 }, (_, i) => `x${i}="1" `).join('')}ref="C9">1</f></c>`)) + many(3, 9) + row(10, `<c r="A10"><f>${'1+'.repeat(4000)}1</f></c>`))
  const { check } = await sheet(xml)
  const started = performance.now()
  await check(9, 10)
  expect(performance.now() - started).toBeLessThan(5000)
}, 30_000)

test('gives up looking when nearly every row has to be parsed, and reads the rest in the present way', async () => {
  const kept = (r: number) => row(r, `<c r="A${r}" t="inlineStr"><f t="shared" si="${r}" ref="A${r}">1</f><is><t>${'x'.repeat(1e5)}</t></is></c>`)
  // After the point of giving up: rows that could be left out, one of them without r, and a comment.
  const xml = sheetData(many(1, 220, kept) + many(221, 300) + '<row><c><v>301</v></c></row><!-- c -->' + many(302, 320))
  const { check, whole } = await sheet(xml)
  for (const [from, to] of [[215, 225], [290, 320]] as const) await check(from, to)
  expect((await check(290, 320)).parsed).toBeGreaterThanOrEqual(await whole())
  // A little that has to be parsed does not stop the looking.
  const few = await sheet(sheetData(many(1, 30, kept) + many(31, 400)))
  expect((await few.check(390, 400)).parsed).toBeLessThan((await few.whole()) - 10_000)
}, 60_000)
