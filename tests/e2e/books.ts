// The invented workbooks of the browser tests.
import { type FixtureCell, type FixtureExtras, type FixtureSheet, MAIN, makeXlsx, rel } from '../fixtures/make'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export type File = ReturnType<typeof upload>
export const upload = (name: string, buffer: Uint8Array | string) => ({ name, mimeType: XLSX, buffer: Buffer.from(buffer) })
export const book = (name: string, sheets: FixtureSheet[], extras?: FixtureExtras) => upload(name, makeXlsx(sheets, extras))
export const simple = (name: string) => book(name, [{ name: 'Data', cells: { A1: { value: 1 } } }])

/** Style 1 is #,##0 and style 2 a fraction, which we do not follow. */
export const styles: FixtureExtras = {
  // Past the ids of 200 sheets, which are rId1 and on.
  rels: rel('rId900', 'styles', 'styles.xml'),
  parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="3"/><xf numFmtId="12"/></cellXfs></styleSheet>` },
}
export const text = (value: string): FixtureCell => ({ value })
export const n = (value: number): FixtureCell => ({ value, style: 1 })
export const f = (formula: string, value?: FixtureCell['value']): FixtureCell => ({ formula, value, style: 1 })

/** Four linked sheets, without a fault. */
export const cafe = (name = 'cafe.xlsx') =>
  book(
    name,
    [
      { name: 'Assumptions', cells: { A1: text('Prices, rent and growth'), A2: text('Price per cup'), B2: n(120), A3: text('Cups per year'), B3: n(54000), A4: text('Rent'), B4: n(600000) } },
      { name: 'Costs', cells: { A1: text('Running costs'), A2: text('Rent'), B2: f('Assumptions!B4', 600000), A3: text('Pay'), B3: n(1200000), A4: text('Supplies'), B4: n(4200000) } },
      { name: 'Profit', cells: { A1: text('Profit and cash'), A2: text('Total sales'), B2: f('Assumptions!B2*Assumptions!B3', 6480000), A3: text('Total costs'), B3: f('SUM(Costs!B2:B4)', 6000000) } },
      { name: 'Summary', cells: { A1: text('Plan at a glance'), A2: text('Profit, Year 1'), B2: f('Profit!B2-Profit!B3', 480000) } },
    ],
    styles,
  )

/** Eight sheets, with a hidden list and one error cell. */
export function plan() {
  const suppliers: Record<string, FixtureCell> = { A1: text('Who we buy from'), A2: text('Supplier'), B2: text('Status'), C2: text('Monthly cost'), A23: text('Supplier 21') }
  for (let i = 0; i < 20; i++) {
    suppliers[`A${i + 3}`] = text(`Supplier ${i + 1}`)
    suppliers[`B${i + 3}`] = text(i < 12 ? 'Agreed' : i < 17 ? 'Waiting' : 'Rejected')
    suppliers[`C${i + 3}`] = n(1200 + i)
  }
  return book(
    'Cafe plan 2027.xlsx',
    [
      { name: 'Assumptions', cells: { A1: text('Prices, rent and growth'), A2: text('Price per cup'), B2: n(120), A3: text('Cups per year'), B3: n(54000), A4: text('Rent'), B4: n(600000) } },
      { name: 'Loan', cells: { A1: text('Loan terms'), A2: text('Loan repayment'), B2: n(68000) } },
      { name: 'Sales', cells: { A1: text('Sales by month'), A2: text('Total sales'), B2: f('Assumptions!B2*Assumptions!B3', 6480000) } },
      { name: 'Staff', cells: { A1: text('Staff and pay'), A2: text('Yearly pay'), B2: f('Assumptions!B4*2', 1200000) } },
      { name: 'Costs', cells: { A1: text('Running costs'), A2: text('Rent'), B2: f('Assumptions!B4', 600000), A3: text('Pay'), B3: f('Staff!B2', 1200000), A4: text('Supplies'), B4: n(4200000), A5: text('Cost per day'), B5: f('B2/0', { error: '#DIV/0!' }) } },
      { name: 'Profit', cells: { A1: text('Profit and cash'), A2: text('Total sales'), B2: f('Sales!B2', 6480000), A3: text('Total costs'), B3: f('SUM(Costs!B2:B4)+Loan!B2', 6068000) } },
      { name: 'Summary', cells: { A1: text('Plan at a glance'), A2: text('Profit, Year 1'), B2: f('Profit!B2-Profit!B3', 412000), A3: text('Months until it pays back'), B3: f('ROUND(Profit!B3/(Profit!B2-Profit!B3),0)', 15) } },
      { name: 'Suppliers', cells: suppliers, state: 'hidden' },
    ],
    styles,
  )
}

/** One result, twice the typed number. */
export const answer = (input: number, stored?: number) =>
  book('answer.xlsx', [
    { name: 'Inputs', cells: { A1: { value: 'Price' }, B1: { value: input } } },
    { name: 'Result', cells: { A1: { value: 'Answer' }, B1: { formula: 'Inputs!B1*2', value: stored } } },
  ])

/** A result in each state. */
export const states = () =>
  book('states.xlsx', [{ name: 'S', cells: { A1: text('Good'), B1: f('1+1', 2), A2: text('Wrong'), B2: f('1+2', 7), A3: text('Dice'), B3: f('RAND()', 0.5), A4: text('Empty'), B4: f('1+3') } }])

/** A typed number among formulas, so that a check names it. */
export function pattern() {
  const cells: Record<string, FixtureCell> = { A1: text('Month'), B1: text('Total'), A20: text('Sum'), B20: f('SUM(B2:B15)', 100) }
  for (let row = 2; row <= 15; row++) Object.assign(cells, { [`A${row}`]: text(`Month ${row}`), [`B${row}`]: row === 9 ? n(9) : f(`C${row}*1`, 7), [`C${row}`]: n(7) })
  return book('months.xlsx', [{ name: 'S', cells }], styles)
}

/** Every typed sheet but one feeds Total. Long names, a Bangla one, a hidden one and an error. */
export function many() {
  const names = Array.from({ length: 198 }, (_, i) => (i === 1 ? 'বিক্রির হিসাব' : i === 2 ? 'Regional warehouse costs, Q1 27' : `In ${i + 1}`))
  const sheets: FixtureSheet[] = names.map((name, i) => ({ name, cells: { A1: text(`Amount ${i + 1}`), B1: n(i) }, ...(i === 197 && { state: 'hidden' as const }) }))
  sheets.push({ name: 'Total', cells: { A1: text('Everything we spend in all the places we buy from'), B1: f(names.map((name) => `'${name}'!B1`).join('+'), (197 * 198) / 2), A2: text('A very wide number'), B2: f('123456789012*1000', 123456789012000), A3: text('Broken'), B3: f('1/0', { error: '#DIV/0!' }) } })
  sheets.push({ name: 'Old prices', cells: { A1: text('Old price'), B1: n(3) } })
  return book('Everything we spend 2027.xlsx', sheets, styles)
}

/** Formulas that all come down lists or read each other, so that no result stands out. */
export function noResult(linked = false) {
  const cells: Record<string, FixtureCell> = { A1: text('Item'), B1: text('Cost'), C1: text('With tax') }
  for (let row = 2; row <= 40; row++) Object.assign(cells, { [`A${row}`]: text(`Item ${row}`), [`B${row}`]: n(row), [`C${row}`]: f(`B${row}*2`, row * 2) })
  return book('list.xlsx', [{ name: 'Items', cells }, { name: 'Notes', cells: { A1: linked ? f('Items!A2', 'Item 2') : text('Remember') } }], styles)
}

/** A part over 128 MB makes the workbook big. Spaces pack to almost nothing, and the reader wants a tag now and then. */
const PADDING = () => `${' '.repeat(16 * 1024 * 1024)}<pad/>`.repeat(9)
const cellXml = (address: string, value: string | number) => (typeof value === 'number' ? `<c r="${address}"><v>${value}</v></c>` : `<c r="${address}" t="inlineStr"><is><t>${value}</t></is></c>`)

export function big() {
  const rows = Array.from({ length: 3000 }, (_, i) => {
    const r = i + 1
    const values = r === 1 ? [cellXml('A1', 'Name'), cellXml('B1', 'Paid')] : [cellXml(`A${r}`, `Person ${r}`), cellXml(`B${r}`, r)]
    if (r === 2) values.push('<c r="D2"><f>B2500*2</f><v>5000</v></c>')
    return `<row r="${r}">${values.join('')}</row>`
  })
  return book('big.xlsx', [{ name: 'People', xml: `<sheetData>${rows.join('')}</sheetData>${PADDING()}` }])
}

/** As large, with `count` errors. Only the `first` of them are in the first rows: 50 rows of numbers come before the others. */
export function bigErrors(count: number, first = count) {
  const error = (r: number) => `<row r="${r}"><c r="A${r}" t="e"><v>#N/A</v></c></row>`
  const rows = Array.from({ length: count }, (_, i) => error(i < first ? i + 1 : i + 51))
  if (first < count) rows.splice(first, 0, ...Array.from({ length: 50 }, (_, i) => `<row r="${first + i + 1}">${cellXml(`A${first + i + 1}`, 1)}</row>`))
  return book('big.xlsx', [{ name: 'People', xml: `<sheetData>${rows.join('')}</sheetData>${PADDING()}` }])
}

/** As large, with a list of three columns and no formula. */
export function bigList() {
  const rows = Array.from({ length: 80 }, (_, i) => `<row r="${i + 1}">${(i ? [`Person ${i}`, i, i] : ['Name', 'Paid', 'Amount']).map((v, c) => cellXml(`${'ABC'[c]}${i + 1}`, v)).join('')}</row>`)
  return book('big.xlsx', [{ name: 'People', xml: `<sheetData>${rows.join('')}</sheetData>${PADDING()}` }])
}
