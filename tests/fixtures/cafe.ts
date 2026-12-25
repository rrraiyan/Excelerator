// The café example: an invented plan for a year, as an Excel file with every result stored in it.
import { type FixtureCell, type FixtureSheet, MAIN, makeXlsx, rel } from './make'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const PRODUCTS = ['Coffee', 'Tea', 'Cake', 'Sandwiches']
const letter = (n: number) => String.fromCharCode(64 + n)
/** One formula or number for each month. `c` is its column, and `before` the one of the month before. */
const across = (of: (c: string, before: string, month: number) => string | number) => MONTHS.map((_, i) => of(letter(i + 2), letter(i + 1), i))

type Rows = Record<number, (string | number)[]>
/** Texts that start with = are formulas. */
const SHEETS: Record<string, Rows> = {
  'Year summary': {
    1: ['Riverside Café plan 2027'],
    3: ['', 'Year'],
    4: ['Profit for the year', '=B5-B6'],
    5: ['Sales for the year', "='Monthly profit'!N4"],
    6: ['Costs for the year', "='Monthly profit'!N5+'Monthly profit'!N6+'Monthly profit'!N7+'Monthly profit'!N8"],
    7: ['Kept from each 1.00 of sales', '=B4/B5'],
    8: ['Average profit a month', "=AVERAGE('Monthly profit'!B9:M9)"],
    9: ['Loan left in December', "='Loan plan'!M7"],
  },
  'Monthly profit': {
    1: ['Profit by month'],
    3: ['', ...MONTHS, 'Year'],
    4: ['Sales', ...across((c) => `=Sales!${c}8`), '=SUM(B4:M4)'],
    5: ['Ingredients', ...across((c) => `=Ingredients!${c}8`), '=SUM(B5:M5)'],
    6: ['Wages', ...across(() => '=Wages!$B$7'), '=SUM(B6:M6)'],
    7: ['Running costs', ...across(() => "='Running costs'!$B$9"), '=SUM(B7:M7)'],
    8: ['Loan interest', ...across((c) => `='Loan plan'!${c}5`), '=SUM(B8:M8)'],
    9: ['Profit', ...across((c) => `=${c}4-${c}5-${c}6-${c}7-${c}8`), '=SUM(B9:M9)'],
  },
  Sales: {
    1: ['Sales by month'],
    3: ['', ...MONTHS],
    // Cake in August was typed over its formula, for the checks to find.
    ...Object.fromEntries(PRODUCTS.map((p, i) => [4 + i, [p, ...across((c, _, m) => (i === 2 && m === 7 ? 5200 : `=Customers!${c}4*Customers!${c}5*Customers!$B$${9 + i}*Prices!$B$${4 + i}`))]])),
    8: ['All sales', ...across((c) => `=SUM(${c}4:${c}7)`)],
  },
  Ingredients: {
    1: ['What the ingredients cost'],
    3: ['', ...MONTHS],
    ...Object.fromEntries(PRODUCTS.map((p, i) => [4 + i, [p, ...across((c) => `=Customers!${c}4*Customers!${c}5*Customers!$B$${9 + i}*Prices!$C$${4 + i}`)]])),
    8: ['All ingredients', ...across((c) => `=SUM(${c}4:${c}7)`)],
  },
  Wages: { 1: ['Wages in one month'], 3: ['', 'Month'], 4: ['Manager', '=Team!B4*Team!C4*Team!D4'], 5: ['Baristas', '=Team!B5*Team!C5*Team!D5'], 6: ['Kitchen', '=Team!B6*Team!C6*Team!D6'], 7: ['All wages', '=SUM(B4:B6)'] },
  'Loan plan': {
    1: ['Paying back the loan'],
    3: ['', ...MONTHS],
    4: ['Owed at the start', ...across((_, before, m) => (m ? `=${before}7` : '=Loan!B4'))],
    5: ['Interest', ...across((c) => `=${c}4*Loan!$B$5/12`)],
    6: ['Paid back', ...across(() => '=Loan!$B$6')],
    7: ['Owed at the end', ...across((c) => `=${c}4-${c}6`)],
  },
  Customers: {
    1: ['How many people come in'],
    3: ['', ...MONTHS],
    4: ['Customers a day', 118, 124, 138, 149, 158, 171, 183, 176, 160, 151, 142, 165],
    5: ['Days open', 26, 24, 27, 25, 26, 26, 27, 26, 26, 27, 25, 24],
    8: ['What each customer buys', 'On average'],
    9: ['Coffees for each customer', 0.85],
    10: ['Teas for each customer', 0.25],
    11: ['Cakes for each customer', 0.35],
    12: ['Sandwiches for each customer', 0.3],
  },
  Prices: { 1: ['Prices'], 3: ['', 'Price', 'Ingredients cost'], 4: ['Coffee', 3.4, 0.7], 5: ['Tea', 2.6, 0.4], 6: ['Cake', 3.9, 1.3], 7: ['Sandwiches', 6.5, 2.4] },
  Team: { 1: ['Who works here'], 3: ['', 'People', 'Hours a month', 'Pay an hour'], 4: ['Manager', 1, 160, 18], 5: ['Baristas', 3, 140, 12.5], 6: ['Kitchen', 1, 120, 13] },
  'Running costs': { 1: ['Costs that stay the same each month'], 3: ['', 'Month'], 4: ['Rent', 4200], 5: ['Energy', 780], 6: ['Insurance', 190], 7: ['Marketing', 250], 8: ['Repairs', 150], 9: ['All running costs', '=SUM(B4:B8)'] },
  Loan: { 1: ['The loan'], 3: ['', 'Amount'], 4: ['Money borrowed', 45000], 5: ['Interest a year', 0.065], 6: ['Paid back each month', 750] },
  'Old prices': { 1: ['Prices before this plan'], 3: ['', '2025', '2026', 'New ÷ old'], 4: ['Coffee', 3.1, 3.2, '=C4/B4'], 5: ['Tea', 2.3, 2.5, '=C5/B5'], 6: ['Cake', 3.6, 3.7, '=C6/B6'], 7: ['Sandwiches', 0, 6.2, '=C7/B7'] },
}

/** The formats, by the place they have in the styles part below. */
const STYLE = { title: 1, heading: 2, money: 3, count: 4, percent: 5, total: 6, totalName: 7 }
const STYLES =
  `<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>` +
  '<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color auto="1"/></top><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right"/></xf>' +
  '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="4" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>' +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'

/** Whole numbers of people, days and hours. */
const isCount = (sheet: string, row: number, col: number) => (sheet === 'Customers' && row < 8) || (sheet === 'Team' && col < 4)
const isTotal = (name: string | number) => /^All |^Profit$/.test(String(name))

const REF = /(?:'([^']+)'!|([A-Za-z]+)!)?\$?([A-Z])\$?(\d+)(?::([A-Z])(\d+))?/g
type Result = number | { error: string }

/** Works out the formulas above: + - * / and SUM and AVERAGE of a block. */
function resultOf(sheet: string, row: number, col: number): Result {
  const text = SHEETS[sheet]![row]?.[col - 1]
  if (typeof text !== 'string') return text ?? 0
  const code = text.slice(1).replace(REF, (_, quoted, plain, c1, r1, c2 = c1, r2 = r1) => {
    const values: number[] = []
    for (let r = Number(r1); r <= Number(r2); r++)
      for (let c = c1.charCodeAt(0) - 64; c <= c2.charCodeAt(0) - 64; c++) {
        const value = resultOf(quoted ?? plain ?? sheet, r, c)
        if (typeof value !== 'number') throw new Error('No formula here uses an error')
        values.push(value)
      }
    return values.map((v) => `(${v})`).join(',')
  })
  const sum = (...of: number[]) => of.reduce((a, b) => a + b, 0)
  const value: number = new Function('SUM', 'AVERAGE', `return ${code}`)(sum, (...of: number[]) => sum(...of) / of.length)
  return Number.isFinite(value) ? value : { error: '#DIV/0!' }
}

export function cafeWorkbook() {
  const sheets = Object.entries(SHEETS).map(([name, rows]): FixtureSheet => {
    const cells: Record<string, FixtureCell> = {}
    for (const [key, values] of Object.entries(rows)) {
      const row = Number(key)
      const total = isTotal(values[0]!)
      values.forEach((value, i) => {
        if (value === '') return
        const col = i + 1
        const heading = row === 3 || (name === 'Customers' && row === 8)
        const formula = typeof value === 'string' && value.startsWith('=')
        const text = typeof value === 'string' && !formula
        const style = text
          ? row === 1 ? STYLE.title : heading && i ? STYLE.heading : total ? STYLE.totalName : undefined
          : total ? STYLE.total : name === 'Loan' && row === 5 ? STYLE.percent : isCount(name, row, col) ? STYLE.count : STYLE.money
        cells[letter(col) + row] = { ...(formula ? { formula: value.slice(1), value: resultOf(name, row, col) } : { value }), ...(style && { style }) }
      })
    }
    const columns = Math.max(...Object.values(rows).map((values) => values.length))
    // Titles may run on over the cells beside them.
    const longest = Math.max(...Object.entries(rows).flatMap(([row, values]) => (row === '1' ? [] : [String(values[0]).length])))
    return { name, cols: [longest + 3, ...Array.from({ length: columns - 1 }, () => (columns > 5 ? 11 : 16))], cells }
  })
  return makeXlsx(sheets, {
    rels: rel('rId900', 'styles', 'styles.xml'),
    types: '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    parts: { 'xl/styles.xml': STYLES },
  })
}
