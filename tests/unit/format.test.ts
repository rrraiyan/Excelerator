import { expect, test } from 'vitest'
import { formatKind, formatValue, shownFormula } from '../../src/analysis/format'
import type { Value } from '../../src/types'

type Case = [Value, string | undefined, string, boolean?]
const check = (cases: Case[], date1904 = false) => {
  for (const [value, numFmt, text, exact = true] of cases) expect([value, numFmt, formatValue(value, numFmt, date1904)]).toEqual([value, numFmt, { text, exact }])
}

test('shows dates in both date systems', () => {
  check([[46418, 'd mmm yyyy', '31 Jan 2027'], [46418, 'dd/mm/yy', '31/01/27'], [46418, 'dddd, mmmm d, yyyy', 'Sunday, January 31, 2027'], [46418.75, 'd-mmm-yy h:mm AM/PM', '31-Jan-27 6:00 PM'], [0.5, 'hh:mm:ss', '12:00:00'], [46418, '[$-409]d\\ mmm\\ yy;@', '31 Jan 27']])
  check([[46418, 'd mmm yyyy', '1 Feb 2031'], [0, 'd mmm yyyy', '1 Jan 1904']], true)
})

test('counts 29 February 1900, as Excel does', () => {
  check([[1, 'd mmm yyyy', '1 Jan 1900'], [59, 'd mmm yyyy', '28 Feb 1900'], [60, 'd mmm yyyy', '29 Feb 1900'], [61, 'd mmm yyyy', '1 Mar 1900'], [1, 'ddd', 'Sun']])
})

test('shows numbers with thousands, decimals, percentages and currency', () => {
  check([
    [0.12, '0%', '12%'], [0.125, '0.00%', '12.50%'], [1234567.5, '#,##0', '1,234,568'], [1.005, '0.00', '1.01'], [5, '000', '005'], [0, '#,###', ''], [2.5, '0.0#', '2.5'],
    [-1250, '#,##0', '-1,250'], [-1250, '$#,##0', '-$1,250'], [1250, '"Tk "#,##0', 'Tk 1,250'], [1250, '[$£-809]#,##0.00', '£1,250.00'],
  ])
})

test('uses the section for negative and zero values, and ignores colours', () => {
  check([
    [-1250, '#,##0 ;(#,##0)', '(1,250)'], [1250, '#,##0_);[Red](#,##0)', '1,250'], [-1250, '#,##0_);[Red](#,##0)', '(1,250)'], [0, '#,##0;(#,##0);"-"', '-'],
    [1250, '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)', '$1,250.00'], [0, '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)', '$-'], [5, ';;;', ''],
  ])
})

test('shows text, truth values, errors and empty cells', () => {
  check([['Rent', '#,##0', 'Rent'], ['Rent', '0;0;0;"Item: "@', 'Item: Rent'], ['Rent', ';;;', ''], [true, '0', 'TRUE'], [{ error: '#DIV/0!' }, '0%', '#DIV/0!'], [null, '0', '']])
})

test('shows a number without a format when it is short enough', () => {
  check([[1234.5, undefined, '1234.5'], [0.1 + 0.2, 'General', '0.3'], [-7, undefined, '-7'], [1 / 3, undefined, String(1 / 3), false], [1e-9, undefined, '1e-9', false]])
})

test('gives the plain value for anything it cannot show exactly', () => {
  const cases: [number, string][] = [
    [1234, '0.00E+00'], [0.5, '# ?/?'], [5, '[>=100]0;0'], [1234567, '#,##0,'], [30.5, '[h]:mm:ss'], [0.5, 'mm:ss.0'], [46418, '[$-804]d mmm yyyy'], [46418, 'mmmmm'],
    [-1, 'd mmm yyyy'], [0, 'd mmm yyyy'], [5, '0 kg'], [5, '000-000'], [-0.001, '0'], [5, '[$-F800]dddd'],
  ]
  check(cases.map(([value, numFmt]) => [value, numFmt, String(value), false]))
})

test('gives the plain value for conditions, lone question marks and a hidden truth value', () => {
  check([
    [-5, '[>=1000]#,##0,"K";0', '-5', false], [-5, '[<0]-0;0', '-5', false], ['Rent', '[>0]0;0;0;@', 'Rent', false],
    [5, '?', '5', false], [3, '?" pcs"', '3', false], [0.5, '?/?', '0.5', false], [0, '?', '0', false],
    [0, '0;-0;"-"??', '-'],
  ])
  for (const value of [true, false]) expect(formatValue(value, ';;;', false)).toEqual({ text: value ? 'TRUE' : 'FALSE', exact: false })
})

test('tells the kinds of numbers apart by their formats', () => {
  const same = (kind: string, formats: (string | undefined)[]) => expect(formats.map(formatKind), kind).toEqual(formats.map(() => kind))
  same('date', ['m/d/yyyy', 'd-mmm', 'mmm-yy', 'mmmm', 'yyyy', 'm/d/yyyy h:mm', '[$-409]d mmmm yyyy'])
  same('time', ['h:mm', 'h:mm AM/PM', 'mm:ss', '[h]:mm:ss', '[mm]:ss', 'mm:ss.0', '[m]', '[mm]', '[m]" min"'])
  same('=', [undefined, 'General', '@', '0', '0.00', '#,##0', '#,##0 ;[Red](#,##0)', '#,##0.00 ;(#,##0.00);"-"', '_(* #,##0_);_(* (#,##0);_(* "-"??_);_(@_)', '0;-0;"nil"', '[$-409]0', '[$-en-US]#,##0'])
  same('=%', ['0%', '0.00%', '0%;-0%'])
  same('=BDT', ['"BDT" 0', '"BDT"#,##0.00'])
  same('=$', ['$#,##0', '\\$0', '[$$-409]#,##0', '[$$-en-US]#,##0.00', '[$$]0', '$#,##0_);($#,##0)', '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)'])
  same('=€', ['€0', '[$€-407]#,##0', '#,##0 [$€-de-DE];-#,##0 [$€-de-DE]'])
})

test('a formula is shown as Excel writes it, leaving quoted text alone', () => {
  const links = ['file:///C:\\Users\\a\\Prices.xlsx', 'https://example.test/x/My%20File.xlsx?web=1', 'xl/externalLinks/externalLink3.xml']
  const shows = (formula: string) => shownFormula(formula, links)
  expect(shows('_xlfn.XLOOKUP(A1,B:B,C:C)')).toBe('XLOOKUP(A1,B:B,C:C)')
  expect(shows('_xlfn._xlws.FILTER(A1:A9,A1:A9>0)')).toBe('FILTER(A1:A9,A1:A9>0)')
  expect(shows('_xlfn.LET(_xlpm.x,1,_xlpm.x+1)')).toBe('LET(x,1,x+1)')
  expect(shows('"_xlfn. [1]S!A1 _xlfn.SINGLE(A1)"&A1')).toBe('"_xlfn. [1]S!A1 _xlfn.SINGLE(A1)"&A1')
  expect(shows("'_xlfn. sheet'!A1")).toBe("'_xlfn. sheet'!A1")
  expect(shows('SUM(_xlfn.ANCHORARRAY(C1))')).toBe('SUM(C1#)')
  expect(shows("_xlfn.ANCHORARRAY('My sheet'!$C$1)")).toBe("'My sheet'!$C$1#")
  expect(shows('_xlfn.SINGLE(A1:A3)*2')).toBe('@A1:A3*2')
  // Anything longer than a reference or a name is left as it is.
  expect(shows('_xlfn.SINGLE(INDEX(A:A,1))')).toBe('_xlfn.SINGLE(INDEX(A:A,1))')
  expect(shows('[1]Data!A1+1')).toBe('[Prices.xlsx]Data!A1+1')
  expect(shows("'[1]Q 1'!A1")).toBe("'[Prices.xlsx]Q 1'!A1")
  // A name with a space needs the quotes Excel puts round it.
  expect(shows('[2]Data!A1')).toBe("'[My%20File.xlsx]Data'!A1")
  // Unknown file, the workbook itself, a column of a table.
  expect(shows('[3]Data!A1+[9]Data!A1+[0]Data!A1+Table1[1]')).toBe('[3]Data!A1+[9]Data!A1+[0]Data!A1+Table1[1]')
})

test('the own row of a table is written with @, and other table brackets stay', () => {
  const shows = (formula: string) => shownFormula(formula, [])
  expect(shows('Sales[[#This Row],[Qty]]*2')).toBe('Sales[@Qty]*2')
  expect(shows('Sales[[#This Row],[Net sales]]')).toBe('Sales[@[Net sales]]')
  expect(shows('SUM(Sales[[#This Row],[A]:[B]])')).toBe('SUM(Sales[@[A]:[B]])')
  expect(shows("Sales[[#This Row],[Qty]]+Sales[[#This Row],['#]]")).toBe("Sales[@Qty]+Sales[@['#]]")
  for (const kept of ['"Sales[[#This Row],[Qty]]"', 'Sales[[#This Row],[#Data],[Qty]]', 'Sales[#This Row]', 'SUM(Sales[[#Headers],[Qty]])', 'SUM(Sales[[A]:[B]])']) expect(shows(kept)).toBe(kept)
})
