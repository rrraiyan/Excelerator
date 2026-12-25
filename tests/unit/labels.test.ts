import { expect, test } from 'vitest'
import { explain, labelFor, treeOf } from '../../src/analysis/labels'
import { parseArea } from '../../src/package/refs'
import { key, type RawBook, type RawCell, type RawSheet, type Value } from '../../src/types'

/** A string starting with "=" is a formula without a stored result. */
type Content = Value | { value?: Value; formula?: string; numFmt?: string; arrayRef?: string }

function sheet(name: string, content: Record<string, Content>, merges: string[] = []): RawSheet {
  const cells = Object.entries(content).map(([address, given]): RawCell => {
    const { r1: row, c1: col } = parseArea('', address)!
    if (typeof given === 'string' && given.startsWith('=')) return { row, col, value: undefined, formula: given.slice(1) }
    return given !== null && typeof given === 'object' && !('error' in given) ? { row, col, value: undefined, ...given } : { row, col, value: given }
  })
  cells.sort((a, b) => a.row - b.row || a.col - b.col)
  return { name, path: '', hidden: false, cells, merges, dataTables: [], tables: [], rowCount: Math.max(0, ...cells.map((c) => c.row)), colCount: Math.max(0, ...cells.map((c) => c.col)), columns: [], sheetLinks: [] }
}

const bookOf = (sheets: RawSheet[], names: RawBook['names'] = []): RawBook => ({
  big: false, cellCount: 0, sheets, names, externalLinks: [], otherRefs: [], rulesPick: false, hasMacros: false, date1904: false, fingerprint: '',
})

function ref(address: string, sheet = 'Main') {
  const { r1: row, c1: col } = parseArea('', address)!
  return { sheet, row, col }
}
const label = (book: RawBook, address: string, corrections = {}, on?: string) => labelFor(book, ref(address, on), corrections)
const text = (book: RawBook, address: string) => label(book, address).text

const budget = bookOf([
  sheet('Main', {
    A1: 'Item', B1: 2027, C1: 2028,
    A2: 'Rent', B2: 1200, C2: 1300,
    A3: 'Food', B3: 300, C3: 320,
    A4: 'Travel', B4: 80, C4: 90,
    A5: 'Power', B5: 60, C5: { formula: 'C2*2', value: 2600 },
  }),
])

test('joins the text to the left with the year above', () => {
  expect(label(budget, 'B2')).toEqual({ text: 'Rent, 2027', source: 'both' })
  expect(label(budget, 'C5')).toEqual({ text: 'Power, 2028', source: 'both' })
  expect(label(budget, 'A3')).toEqual({ text: 'Item', source: 'above' })
  expect(label(budget, 'B1')).toEqual({ text: 'Item', source: 'left' })
})

test('gives the address when there is no text nearby', () => {
  const book = bookOf([sheet('Main', { B2: 5, B7: 9, D7: '=B7' })])
  expect(label(book, 'B7')).toEqual({ text: 'B7', source: 'none' })
  expect(label(book, 'AA12')).toEqual({ text: 'AA12', source: 'none' })
  expect(label(book, 'A1', {}, 'Gone')).toEqual({ text: 'A1', source: 'none' })
})

test("a text cell's own value is not its label", () => {
  expect(label(bookOf([sheet('Main', { A1: 'Title' })]), 'A1')).toEqual({ text: 'A1', source: 'none' })
})

test('a correction wins over everything', () => {
  const corrections = { [key(ref('B2'))]: 'Office rent', [key(ref('H9'))]: 'Spare' }
  expect(label(budget, 'B2', corrections)).toEqual({ text: 'Office rent', source: 'corrected' })
  expect(label(budget, 'H9', corrections)).toEqual({ text: 'Spare', source: 'corrected' })
  const summed = bookOf([sheet('Main', { A2: 'Rent', B2: 1, C2: '=B2' })])
  expect(explain(summed, ref('C2'), corrections).sentence).toBe('Shows the same value as Office rent.')
})

test('merged cells apply across their whole span', () => {
  const book = bookOf([sheet('Main', { B1: 'Revenue', A3: 'Cash', B3: 1, C3: 2, B4: 3, C4: 4, A6: 'Total', D6: 9 }, ['B1:C1', 'A3:A4', 'A6:C6'])])
  expect(text(book, 'C3')).toBe('Cash, Revenue')
  expect(text(book, 'B4')).toBe('Cash, Revenue')
  expect(text(book, 'D6')).toBe('Total')
  // Inside its own merge a text is not a label for itself.
  expect(label(book, 'A4').source).toBe('none')
  const dated = bookOf([sheet('Main', { B1: 'Plan', B3: 7, C3: 8 }, ['B1:C2'])])
  expect(text(dated, 'C3')).toBe('Plan')
})

test('text over 80 characters is a note, never a label', () => {
  const note = 'x'.repeat(81)
  const book = bookOf([sheet('Main', { C1: note, A3: 'Short', B3: note, C3: 5, A5: 'y'.repeat(80), B5: 1 })])
  expect(label(book, 'C3')).toEqual({ text: 'Short', source: 'left' })
  expect(text(book, 'B5')).toBe('y'.repeat(80))
})

test('symbols and blanks are not labels', () => {
  const book = bookOf([sheet('Main', { A2: 'Rent', B2: '-', C2: '  ', D2: 5 })])
  expect(text(book, 'D2')).toBe('Rent')
})

test('typed numbers are not labels unless they are year or date headers', () => {
  // One year-like number beside a text is an amount.
  const amounts = bookOf([sheet('Main', { A1: 'Rent', B1: 2000, B2: 300, C4: 2027, D4: 5, D5: 6 })])
  expect(label(amounts, 'B2')).toEqual({ text: 'B2', source: 'none' })
  expect(label(amounts, 'D5')).toEqual({ text: 'D5', source: 'none' })
  const months = bookOf([
    sheet('Main', { B1: { value: 46388, numFmt: 'mmm yyyy' }, C1: { value: 46419, numFmt: 'mmm yyyy' }, A2: 'Sales', B2: 10, C2: 20 }),
  ])
  expect(text(months, 'C2')).toBe('Sales, Feb 2027')
  const formulaYears = bookOf([sheet('Main', { B1: 2027, C1: { formula: 'B1+1', value: 2028 }, C2: 4 })])
  expect(text(formulaYears, 'C2')).toBe('2028')
})

test('a column of dates or years is data, not a header', () => {
  const day = (value: number) => ({ value, numFmt: 'd mmm yyyy' })
  const book = bookOf([sheet('Main', { A1: 'Start', B1: 'End', A2: day(46388), B2: day(46400), A3: day(46420), B3: day(46430), C1: 'Born', D1: 'Joined', C2: 1990, D2: 1991, C3: 1980, D3: 1981 })])
  expect(text(book, 'B3')).toBe('End')
  expect(text(book, 'D3')).toBe('Joined')
})

test('a row that holds typed numbers is data, not a header row', () => {
  const book = bookOf([sheet('Main', { A1: 'Item', B1: 'Cost', C1: 'Paid', A2: 'Rent', B2: 5, C2: 'Yes', A3: 'Food', B3: 'n/a', C3: 'No', A4: 'Power', B4: 7, C4: 'Yes' })])
  expect(text(book, 'B4')).toBe('Power')
  expect(text(book, 'C4')).toBe('Power, Paid')
  expect(text(book, 'A4')).toBe('Item')
})

test('a list of words is not its own header', () => {
  const list = bookOf([sheet('Main', { A1: 'Name', A2: 'Asha', A3: 'Bela', A4: 'Chitra' })])
  expect(text(list, 'A4')).toBe('Name')
  // Under two header rows a number takes the nearest one.
  const two = bookOf([sheet('Main', { B1: 'Budget', B2: 'January', B3: 4 })])
  expect(text(two, 'B3')).toBe('January')
})

test('tells near-identical Bangla sheet names apart', () => {
  // The two names differ by one joiner, and each sheet has its own labels.
  const one = 'র\u200d্যাব'
  const other = 'র্যাব'
  const book = bookOf([sheet(one, { A2: 'ভাড়া', B2: 1 }), sheet(other, { A2: 'খাবার', B2: 2 }), sheet('Main', { A1: 'Total', B1: `='${one}'!B2+'${other}'!B2` })])
  expect(label(book, 'B2', {}, one).text).toBe('ভাড়া')
  expect(label(book, 'B2', {}, other).text).toBe('খাবার')
  expect(label(book, 'B2', {}, 'Main').source).toBe('none')
  expect(explain(book, ref('B1'), {}).sentence).toBe(`Works out ভাড়া on sheet ${one} plus খাবার on sheet ${other}.`)
})

test('stays fast on a large sheet', { timeout: 60_000 }, () => {
  const cells: RawCell[] = []
  for (let col = 1; col <= 50; col++) cells.push({ row: 1, col, value: `Head ${col}` })
  for (let row = 2; row <= 100_000; row++)
    for (let col = 1; col <= 50; col++) cells.push({ row, col, value: col === 1 ? `Row ${row}` : row })
  const large: RawSheet = { ...sheet('Main', {}), cells, rowCount: 100_000, colCount: 50 }
  const book = bookOf([large])
  const started = performance.now()
  for (let i = 0; i < 2000; i++) expect(labelFor(book, { sheet: 'Main', row: 100_000 - i, col: 50 }, {}).text).toBe(`Row ${100_000 - i}, Head 50`)
  expect(performance.now() - started).toBeLessThan(15_000)
})

/** The explanation of a formula placed in H10 of the budget sheet. */
function explained(formula: string, names: RawBook['names'] = []) {
  const main = sheet('Main', {
    A1: 'Item', B1: 2027, C1: 2028,
    A2: 'Rent', B2: 1200, C2: 1300,
    A3: 'Food', B3: 300, C3: 320,
    A4: 'Travel', B4: 80, C4: 90,
    A5: 'Power', B5: 60, C5: 70,
    H10: `=${formula}`,
  })
  const other = sheet('Q1 2024', { A2: 'Tax', B2: 0.15 })
  return explain(bookOf([main, other], names), ref('H10'), {})
}
const sentences = (cases: [string, string | null][]) => {
  for (const [formula, sentence] of cases) expect([formula, explained(formula).sentence]).toEqual([formula, sentence])
}

test('lists the cells a formula uses', () => {
  expect(explained('SUM(B2:B5)')).toEqual({
    sentence: 'Adds up 4 cells: Rent to Power, 2027.',
    parts: [{ label: 'Rent to Power, 2027', ref: 'B2:B5', area: { sheet: 'Main', r1: 2, c1: 2, r2: 5, c2: 2 }, value: null }],
  })
  expect(explained("B2*'Q1 2024'!B2+B2").parts).toEqual([
    { label: 'Rent, 2027', ref: 'B2', area: { sheet: 'Main', r1: 2, c1: 2, r2: 2, c2: 2 }, value: 1200 },
    { label: 'Tax', ref: "'Q1 2024'!B2", area: { sheet: 'Q1 2024', r1: 2, c1: 2, r2: 2, c2: 2 }, value: 0.15 },
  ])
  expect(explained('SUM(B:B)').parts).toEqual([{ label: 'column B', ref: 'B:B', area: { sheet: 'Main', r1: 1, c1: 2, r2: 1048576, c2: 2 }, value: null }])
  expect(explained('OFFSET(B2,1,0)')).toEqual({ sentence: null, parts: [{ label: 'Rent, 2027', ref: 'B2', area: { sheet: 'Main', r1: 2, c1: 2, r2: 2, c2: 2 }, value: 1200 }] })
})

test('a cell without a formula, or filled by an array formula, has no sentence', () => {
  expect(explain(budget, ref('B2'), {})).toEqual({ sentence: null, parts: [] })
  const array = bookOf([sheet('Main', { A1: 1, B1: { formula: 'SUM(A1)', value: 1, arrayRef: 'B1:B2' } })])
  expect(explain(array, ref('B1'), {}).sentence).toBeNull()
})

test('describes totals, averages, smallest and largest', () => {
  sentences([
    ['SUM(B2:B5)', 'Adds up 4 cells: Rent to Power, 2027.'],
    ['SUM(B2)', 'Adds up 1 cell: Rent, 2027.'],
    ['SUM(B2:C2,B5,10)', 'Adds up the cells from Rent, 2027 to 2028, Power, 2027 and 10.'],
    ['SUM(B:B)', 'Adds up all of column B.'],
    ['AVERAGE(B2:B5)', 'Takes the average of 4 cells: Rent to Power, 2027.'],
    ['MIN(B2:B5)', 'Finds the smallest number in 4 cells: Rent to Power, 2027.'],
    ['MAX(B2,C2)', 'Finds the largest of Rent, 2027 and Rent, 2028.'],
  ])
})

test('describes rounding', () => {
  sentences([
    ['ROUND(B2,2)', 'Rounds Rent, 2027 to 2 decimal places.'],
    ['ROUND(B2/B3,1)', 'Rounds (Rent, 2027 divided by Food, 2027) to 1 decimal place.'],
    ['ROUND(B2,0)', 'Rounds Rent, 2027 to the nearest whole number.'],
    ['ROUND(B2,-2)', 'Rounds Rent, 2027 to the nearest 100.'],
  ])
})

test('describes a choice', () => {
  sentences([
    ['IF(B2>1000,"High","Low")', 'If Rent, 2027 is more than 1000, it shows "High". Otherwise it shows "Low".'],
    ['IF(B2<=C2,B3,0)', 'If Rent, 2027 is at most Rent, 2028, it shows Food, 2027. Otherwise it shows 0.'],
    ['IF(B2="",0,B2*2)', 'If Rent, 2027 is blank, it shows 0. Otherwise it shows Rent, 2027 times 2.'],
    ['IF(B2<>5,"",-1)', 'If Rent, 2027 is not equal to 5, it shows nothing. Otherwise it shows minus 1.'],
    ['IF(B2>=5,1)', 'If Rent, 2027 is at least 5, it shows 1. Otherwise it shows FALSE.'],
  ])
})

test('describes conditional totals and counts', () => {
  sentences([
    ['SUMIFS(C2:C5,A2:A5,"Rent")', 'Adds up the numbers from Rent to Power, 2028, counting only those where the matching cell from A2 to A5 (Item) is "Rent".'],
    ['SUMIFS(C2:C5,B2:B5,">=100",A2:A5,A3)', 'Adds up the numbers from Rent to Power, 2028, counting only those where the matching cell from Rent to Power, 2027 is at least 100 and the matching cell from A2 to A5 (Item) matches Item.'],
    ['COUNTIFS(B2:B5,">100")', 'Counts how often a cell from Rent to Power, 2027 is more than 100.'],
    ['COUNTIFS(A2:A5,"<>Rent",B2:B5,5)', 'Counts the places where the cell from A2 to A5 (Item) is not "Rent" and the matching cell from Rent to Power, 2027 is 5.'],
  ])
})

test('describes lookups', () => {
  sentences([
    ['_xlfn.XLOOKUP("Food",A2:A5,B2:B5)', 'Finds "Food" in the cells from A2 to A5 (Item) and shows the matching cell from Rent to Power, 2027.'],
    ['_xlfn.XLOOKUP(A3,A2:A5,B2:B5,"None")', 'Finds Item in the cells from A2 to A5 (Item) and shows the matching cell from Rent to Power, 2027, or "None" if it is not there.'],
    ['INDEX(B2:B5,MATCH("Food",A2:A5,0))', 'Finds "Food" in the cells from A2 to A5 (Item) and shows the cell at the same position from Rent to Power, 2027.'],
  ])
})

test('describes present value and rate of return', () => {
  sentences([
    ['NPV(0.1,B2:B5)', 'Works out what the amounts from Rent to Power, 2027 are worth today, using 10% as the rate for each period.'],
    ["NPV('Q1 2024'!B2,B2,C2)", 'Works out what Rent, 2027 and Rent, 2028 are worth today, using Tax on sheet Q1 2024 as the rate for each period.'],
    ['IRR(B2:B5)', 'Works out the rate of return for each period from the amounts from Rent to Power, 2027.'],
    ['IRR(B2:B5,0.1)', 'Works out the rate of return for each period from the amounts from Rent to Power, 2027.'],
  ])
})

test('describes plain arithmetic, keeping brackets', () => {
  sentences([
    ['B2', 'Shows the same value as Rent, 2027.'],
    ["'Q1 2024'!B2", 'Shows the same value as Tax on sheet Q1 2024.'],
    ['B2+B3-B4', 'Works out Rent, 2027 plus Food, 2027 minus Travel, 2027.'],
    ['B2*(B3+5)', 'Works out Rent, 2027 times (Food, 2027 plus 5).'],
    ['B2-(B3-B4)', 'Works out Rent, 2027 minus (Food, 2027 minus Travel, 2027).'],
    ['(B2+B3)/2', 'Works out (Rent, 2027 plus Food, 2027) divided by 2.'],
    ['-B2^2', 'Works out (minus Rent, 2027) to the power of 2.'],
    ['-(B2+1)', 'Works out minus (Rent, 2027 plus 1).'],
  ])
})

test('says what a function inside a formula gives', () => {
  sentences([
    ['SUM(B2:B5)*2', 'Works out (the total of Rent to Power, 2027) times 2.'],
    ['ROUND(SUM(B2:B5),0)', 'Rounds the total of Rent to Power, 2027 to the nearest whole number.'],
    ['SUM(ROUND(B2,0))', 'Adds up Rent, 2027 rounded to the nearest whole number.'],
    ['ROUNDUP(B2/B3,0)', 'Rounds (Rent, 2027 divided by Food, 2027) to the nearest whole number, away from 0.'],
    ['ROUNDDOWN(B2,1)', 'Rounds Rent, 2027 to 1 decimal place, towards 0.'],
    ['B2+MAX(B3,B4)', 'Works out Rent, 2027 plus (the largest of Food, 2027 and Travel, 2027).'],
    ['MAX(0,B2-B3)', 'Finds the largest of 0 and (Rent, 2027 minus Food, 2027).'],
    ['MIN(B2,MAX(0,B3))', 'Finds the smallest of Rent, 2027 and (the largest of 0 and Food, 2027).'],
    ['-MIN(B2:B5)', 'Works out minus (the smallest of Rent to Power, 2027).'],
    ['AVERAGE(B2:B5)/B2', 'Works out (the average of Rent to Power, 2027) divided by Rent, 2027.'],
    ['ABS(B2-B3)', 'Shows (Rent, 2027 minus Food, 2027) without a minus sign.'],
    ['B2*10%', 'Works out Rent, 2027 times 10%.'],
    ['SUMPRODUCT(B2:B5,C2:C5)', 'Multiplies each cell of Rent to Power, 2027 by the matching cell of Rent to Power, 2028, and adds up the answers.'],
    ['SUMPRODUCT(B2:B5,C2:C4)', null],
    ['SUMPRODUCT(B2:B5,C2:C5)/SUM(B2:B5)', 'Works out (the total of each cell of Rent to Power, 2027 times the matching cell of Rent to Power, 2028) divided by (the total of Rent to Power, 2027).'],
    ['SUMIFS(C2:C5,A2:A5,"Rent")/B2', 'Works out (the total of the numbers from Rent to Power, 2028 where the matching cell from A2 to A5 (Item) is "Rent") divided by Rent, 2027.'],
    ['COUNTIF(B2:B5,">100")*2', 'Works out (how often a cell from Rent to Power, 2027 is more than 100) times 2.'],
    ['SUMIFS(C2:C5,B2:B5,">"&B2)', 'Adds up the numbers from Rent to Power, 2028, counting only those where the matching cell from Rent to Power, 2027 is more than Rent, 2027.'],
    // More than five things in a list is more than anyone reads.
    ['MAX(B2-1,B3,B4,B5,C2,C3)', null],
    ['OFFSET(B2,1,0)*2', null],
  ])
})

test('describes a choice within a choice, and tests that belong together', () => {
  sentences([
    ['IF(B2>1000,5%,0)', 'If Rent, 2027 is more than 1000, it shows 5%. Otherwise it shows 0.'],
    ['IF(B2>0,SUM(B2:B5),0)', 'If Rent, 2027 is more than 0, it shows the total of Rent to Power, 2027. Otherwise it shows 0.'],
    ['IF(B2>9,"High",IF(B2>5,"Middle","Low"))', 'If Rent, 2027 is more than 9, it shows "High". Otherwise, if Rent, 2027 is more than 5, it shows "Middle". Otherwise it shows "Low".'],
    ['IF(AND(B2>0,B3>0),B2/B3,"")', 'If Rent, 2027 is more than 0 and Food, 2027 is more than 0, it shows Rent, 2027 divided by Food, 2027. Otherwise it shows nothing.'],
    ['IF(OR(B2="",B2=0),"",B2+B3)', 'If Rent, 2027 is blank or Rent, 2027 is equal to 0, it shows nothing. Otherwise it shows Rent, 2027 plus Food, 2027.'],
    ['IF(COUNT(B2:B5)=0,"",SUM(B2:B5))', 'If the count of numbers from Rent to Power, 2027 is equal to 0, it shows nothing. Otherwise it shows the total of Rent to Power, 2027.'],
    ['IF(ISBLANK(B2),0,1)', 'If Rent, 2027 is empty, it shows 0. Otherwise it shows 1.'],
    ['IF(NOT(ISNUMBER(B2)),0,1)', 'If Rent, 2027 is not a number, it shows 0. Otherwise it shows 1.'],
    ['IF(B2=TRUE,1,FALSE)', 'If Rent, 2027 is equal to TRUE, it shows 1. Otherwise it shows FALSE.'],
    ['B2*IF(B3>1,2,3)', 'Works out Rent, 2027 times (2 if Food, 2027 is more than 1, otherwise 3).'],
    ['IFERROR(B2/B3,0)', 'Works out Rent, 2027 divided by Food, 2027. If that gives an error, it shows 0.'],
    ['IFERROR(IF(B2>1,B3,B4),"")', 'If Rent, 2027 is more than 1, it shows Food, 2027. Otherwise it shows Travel, 2027. If any of this gives an error, it shows nothing.'],
    ['SUM(IFERROR(B2/B3,0),B4)', 'Adds up (Rent, 2027 divided by Food, 2027, or 0 if that gives an error) and Travel, 2027.'],
    ['_xlfn.IFS(B2>9,1,B2>5,2)', null],
    // What belongs to which test could be read in two ways.
    ['IF(AND(B2>0,OR(B3>0,B4>0)),1,2)', null],
    ['IF(B2>1,IF(B3>1,1,2),3)', 'If Rent, 2027 is more than 1, it shows (1 if Food, 2027 is more than 1, otherwise 2). Otherwise it shows 3.'],
    ['IF(B2&B3>1,1,2)', null],
  ])
})

test('describes texts that are put together', () => {
  sentences([
    ['B2&B3', 'Joins Rent, 2027 and Food, 2027 into one text.'],
    ['A2&" - "&B2&""', 'Joins Item, " - " and Rent, 2027 into one text.'],
    ['"Total: "&TEXT(SUM(B2:B5),"#,##0")', 'Joins "Total: " and (the total of Rent to Power, 2027) as text in the format "#,##0" into one text.'],
    ['TEXT(B2,"0.0%")', 'Shows Rent, 2027 as text in the format "0.0%".'],
    ['UPPER(A2)&" "&LEFT(A3,3)', 'Joins Item (A2) in capitals, a space and the first 3 characters of Item (A3) into one text.'],
    ['IF(B2>1,"Rent "&B2,"")', 'If Rent, 2027 is more than 1, it shows "Rent " and Rent, 2027 as one text. Otherwise it shows nothing.'],
    ['(B2&B3)*2', null],
    ['""&""', null],
  ])
})

test('keeps what a function gives apart from the list around it', () => {
  sentences([
    ['"Total "&SUM(B2,B3)&B4', 'Joins "Total ", (the total of Rent, 2027 and Food, 2027) and Travel, 2027 into one text.'],
    ['A2&IF(B2>1," late","")&B3', 'Joins Item, (" late" if Rent, 2027 is more than 1, otherwise nothing) and Food, 2027 into one text.'],
    ['SUM(SUMIF(A2:A5,"x",B2:B5),C2)', 'Adds up (the total of the numbers from Rent to Power, 2027 where the matching cell from A2 to A5 (Item) is "x") and Rent, 2028.'],
    ['MAX(COUNTIF(A2:A5,"x"),B2)', 'Finds the largest of (how often a cell from A2 to A5 (Item) is "x") and Rent, 2027.'],
    ['IF(IFERROR(B2,0)>5,1,2)', 'If (Rent, 2027, or 0 if that gives an error) is more than 5, it shows 1. Otherwise it shows 2.'],
    ['LEFT(TRIM(A2),3)', 'Shows the first 3 characters of (Item without extra spaces).'],
    ['TRIM(LEFT(A2,3))', 'Shows (the first 3 characters of Item) without extra spaces.'],
    ['2^3^2', 'Works out (2 to the power of 3) to the power of 2.'],
    ['TEXT(B2,"yyyy")', 'Shows Rent, 2027 as text in the format "yyyy".'],
    ['TEXT(B2,B3)', 'Shows Rent, 2027 as text in the format given by Food, 2027.'],
  ])
})

test('a text is not told as compared with a number, as Excel puts every text after every number', () => {
  sentences([
    ['IF(LEFT(A2,1)>5,1,2)', null],
    ['IF(LEFT(A2,1)=5,1,2)', null],
    ['IF(TEXT(B2,"0")>B3,1,2)', null],
    ['IF(B2*2="5",1,2)', null],
    ['IF(LEFT(A2,1)="5",1,2)', 'If the first character of Item is equal to "5", it shows 1. Otherwise it shows 2.'],
  ])
})

test('describes an exact VLOOKUP', () => {
  sentences([
    ['VLOOKUP("Food",A2:C5,2,0)', 'Finds "Food" in the cells from A2 to A5 (Item) and shows the matching cell from Rent to Power, 2027.'],
    ['VLOOKUP(A3,A2:C5,3,FALSE)', 'Finds Item in the cells from A2 to A5 (Item) and shows the matching cell from Rent to Power, 2028.'],
    ['IFERROR(VLOOKUP(A3,A2:C5,3,FALSE),0)', 'Finds Item in the cells from A2 to A5 (Item) and shows the matching cell from Rent to Power, 2028. If that gives an error, it shows 0.'],
    ['VLOOKUP("Food",A2:C5,2)', null],
    ['VLOOKUP("Food",A2:C5,2,TRUE)', null],
    ['VLOOKUP("Fo*",A2:C5,2,0)', null],
    ['VLOOKUP("Food",A2:C5,4,0)', null],
  ])
})

test('says nothing rather than part of the story', () => {
  sentences(
    [
      'IF(AND(B2,B3),1,2)', 'IF(B2,1,2)', 'B2:B5*2', 'B2=B3',
      'ROUND(B2,B3)', 'ROUND(B2,1.5)', 'SUMIFS(C2:C4,A2:A5,"x")', 'COUNTIFS(B2:B5,"")',
      '_xlfn.XLOOKUP("Food",A2:A5,B2:B5,0,1)', '_xlfn.XLOOKUP("Food",A2:A5,B2:B4)', 'INDEX(B2:B5,MATCH("Food",A2:A5))', 'INDEX(B2:B5,MATCH("Food",A2:A5,1))', 'INDEX(B2:C5,MATCH("Food",A2:A5,0))', 'INDEX(B2:B5,2)',
      'IRR(B2)', 'Rate*2', 'SUM(Gone!A1)', 'SUM([1]Main!A1)', '#REF!+1', 'SUM(B2:B5,)', 'SUM()', 'B2+', '(B2', 'SUM(B2))', '{1,2}', 'SUM((B2,B3))', 'B2 B3', 'TRUE+1',
    ].map((f) => [f, null]),
  )
  expect(explained(`${'('.repeat(9000)}B2${')'.repeat(9000)}`).sentence).toBeNull()
})

test('a repeated category to the left does not name the row when a more telling text stands further left', () => {
  const rows = ['Rent', 'Power', 'Water', 'Repairs']
  const costs = Object.fromEntries(rows.flatMap((name, i) => [[`A${i + 2}`, name], [`B${i + 2}`, 100 * i + 7], [`C${i + 2}`, i % 2 ? 'per year' : 'per month'], [`D${i + 2}`, 5]]))
  const book = bookOf([sheet('Main', { A1: 'Item', B1: 'Amount', C1: 'Paid', D1: 'Monthly', ...costs })])
  expect(text(book, 'D3')).toBe('Power, Monthly')
  expect(text(book, 'B3')).toBe('Power, Amount')
})

test('without a more telling text the nearest one stays, and another table beside it does not lend its names', () => {
  const zones = Object.fromEntries([2, 3, 4, 5, 6].flatMap((r) => [[`A${r}`, r], [`B${r}`, r % 2 ? 'North' : 'South'], [`C${r}`, r * 3]]))
  expect(text(bookOf([sheet('Main', { A1: 'Week', B1: 'Zone', C1: 'Orders', ...zones })]), 'C4')).toBe('South, Orders')
  // Column C is empty, so A and D belong to two tables.
  const beside = Object.fromEntries([2, 3, 4, 5, 6].flatMap((r) => [[`A${r}`, `Item ${r}`], [`B${r}`, r * 2], [`D${r}`, r % 2 ? 'Yes' : 'No'], [`E${r}`, r * 5]]))
  expect(text(bookOf([sheet('Main', { E1: 'Score', ...beside })]), 'E3')).toBe('Yes, Score')
  // Two lists side by side without a gap: the nearest name is a real one.
  expect(text(bookOf([sheet('Main', { A1: 'Cash', B1: 5, C1: 'Loans', D1: 6, A2: 'Stock', B2: 7, C2: 'Payables', D2: 8 })]), 'D2')).toBe('Payables')
})

test('a header that repeats along its row is told apart by the header above it', () => {
  const book = bookOf([
    sheet('Main', { A2: 'Bank', B1: 'Income', C1: 'Income', D1: 'Loans', B2: 'Latest', C2: 'Previous', D2: 'Latest', A3: 'North', B3: 5, C3: 6, D3: 7, E3: '=B3-D3', A4: 'South', B4: 1, C4: 2, D4: 3 }),
  ])
  expect(text(book, 'D3')).toBe('North, Loans, Latest')
  expect(text(book, 'C3')).toBe('North, Previous')
  expect(explain(book, ref('E3'), {}).sentence).toBe('Works out North, Income, Latest minus North, Loans, Latest.')
})

test('two cells with one label are told apart by their addresses', () => {
  const book = bookOf([sheet('Main', { A2: 'Rent', B2: 5, C2: 3, D2: '=B2-C2', E2: '=B2*B2' })])
  expect(explain(book, ref('D2'), {}).sentence).toBe('Works out Rent (B2) minus Rent (C2).')
  expect(explain(book, ref('E2'), {}).sentence).toBe('Works out Rent times Rent.')
})

test('a number typed as text does not name a row, and # can head a column', () => {
  const book = bookOf([sheet('Main', { A1: '#', B1: 'Zone', C1: 'Rate', D1: 'Cover', A2: 1, B2: 'North', C2: '96.9%', D2: 0.9, A3: 2, B3: 'South', C3: '1,200.5', D3: 0.8 })])
  expect(text(book, 'D2')).toBe('North, Cover')
  expect(text(book, 'A3')).toBe('#')
  // With nothing else to go by it still does, as in a table of results by rate.
  expect(text(bookOf([sheet('Main', { A2: '10%', B2: 5 })]), 'B2')).toBe('10%')
})

test('a number in front of a repeated item does not replace its name', () => {
  const book = bookOf([sheet('Main', { A1: '3.1a', B1: 'Fees', C1: 5, A2: '3.2a', B2: 'Fees', C2: 6 })])
  expect(text(book, 'C2')).toBe('Fees')
})

test('a name shaped like a cell beyond the grid is a name, not a cell', () => {
  const names = [{ name: 'YTD2024', ref: 'Main!$C$2*1.1' }, { name: 'YOY2025', ref: '-Main!$C$2' }]
  for (const f of ['YTD2024', 'C3*YOY2025', 'Main!YTD2024']) expect([f, explained(f, names).sentence]).toEqual([f, null])
})

test('compares with text only for being equal, and reads a blank the same from either side', () => {
  sentences([
    ['IF(B2>"",1,2)', null],
    ['IF("a"<B2,1,2)', null],
    ['IF(B2>="x",1,2)', null],
    ['IF(B2<="x",1,2)', null],
    ['IF(""=B2,1,2)', 'If Rent, 2027 is blank, it shows 1. Otherwise it shows 2.'],
    ['IF(""<>B2,1,2)', 'If Rent, 2027 is not blank, it shows 1. Otherwise it shows 2.'],
    ['IF(""="",1,2)', null],
  ])
})

test('does not describe a wildcard search, or a lookup across the other way', () => {
  sentences([
    ['INDEX(B2:B5,MATCH("R*",A2:A5,0))', null],
    ['INDEX(B2:B5,MATCH("R?nt",A2:A5,0))', null],
    ['INDEX(B2:B5,MATCH("R~",A2:A5,0))', null],
    ['_xlfn.XLOOKUP("Rent",B2:B3,B2:C2)', null],
    ['_xlfn.XLOOKUP("Rent",B2:C2,B2:B3)', null],
  ])
})

test('a column with few texts does not stand in for a category column', () => {
  const lines = ['Revenue', 'Cost', 'Profit', 'Revenue', 'Cost', 'Profit']
  const rows = Object.fromEntries(lines.flatMap((line, i) => [[`B${i + 2}`, line], [`C${i + 2}`, i + 1]]))
  const regions = bookOf([sheet('Main', { A1: 'Region', B1: 'Line', C1: 'Amount', A2: 'North', A5: 'South', ...rows })])
  expect(text(regions, 'C2')).toBe('Revenue')
  const comment = bookOf([sheet('Main', { C1: 'Amt', A2: 'checked by Ann', B2: 'Fees', C2: 1, B3: 'Fees', C3: 2, B4: 'Fees', C4: 3, B5: 'Fees', C5: 4 })])
  expect(text(comment, 'C2')).toBe('Fees')
})

test('a placeholder is never a label or a header', () => {
  for (const word of ['TBC', 'tbd', 'TBA', 'N/A', 'na', 'Nil', 'None', 'Pending', 'UNKNOWN']) {
    const book = bookOf([sheet('Main', { B1: 'Cost', A2: 'Power', B2: word, A3: 'Gas', B3: 100, C3: word, D3: 5 })])
    expect([word, text(book, 'B3'), text(book, 'D3')]).toEqual([word, 'Gas, Cost', 'Gas'])
  }
  // It still holds its place in a list.
  const list = bookOf([sheet('Main', { A1: 'Status', A2: 'Yes', A3: 'TBC', A4: 'No' })])
  expect(text(list, 'A4')).toBe('Status')
})

test('rows of dates or amounts under a header row are not headers', () => {
  const day = (value: number) => ({ value, numFmt: 'd mmm yyyy' })
  const tasks = bookOf([
    sheet('Main', { A1: 'Task', B1: 'Start', C1: 'End', A2: 'Design', B2: day(46000), C2: day(46010), A3: 'Build', B3: day(46020), C3: day(46030), A4: 'Days', B4: 20, C4: 25 }),
  ])
  expect(text(tasks, 'B4')).toBe('Days, Start')
  const amounts = bookOf([sheet('Main', { A1: 'Item', B1: 'Budget', C1: 'Actual', A2: 'Rent', B2: 2000, C2: 2001, A3: 'Food', B3: 300, C3: 320 })])
  expect(text(amounts, 'B3')).toBe('Food, Budget')
})

test('a year header is unformatted and does not stand under its own kind', () => {
  const formatted = bookOf([sheet('Main', { B1: { value: 2000, numFmt: '#,##0' }, C1: { value: 2001, numFmt: '#,##0' }, B2: 5 })])
  expect(text(formatted, 'B2')).toBe('B2')
  const zero = bookOf([sheet('Main', { B1: { value: 2026, numFmt: '0' }, C1: { value: 2027, numFmt: 'General' }, B2: 5 })])
  expect(text(zero, 'B2')).toBe('2026')
  const stacked = bookOf([sheet('Main', { B1: 2030, B2: 2000, C2: 2001, B3: 5 })])
  expect(text(stacked, 'B3')).toBe('B3')
  const grouped = bookOf([sheet('Main', { B1: 'Budget', C1: 'Budget', B2: 2026, C2: 2027, B3: 5 })])
  expect(text(grouped, 'B3')).toBe('2026')
})

test('goes further left only across filled cells of the same row', () => {
  const rows = Object.fromEntries([2, 3, 4, 5].flatMap((r) => [[`A${r}`, `Item ${r}`], [`B${r}`, r], [`D${r}`, r % 2 ? 'North' : 'South'], [`E${r}`, r * 5]]))
  // One stray text in the empty column does not join the two tables.
  expect(text(bookOf([sheet('Main', { E1: 'Sales', C20: 'stray', ...rows })]), 'E2')).toBe('South, Sales')
  // A merged text counts for its whole width.
  const merged = bookOf([sheet('Main', { A2: 'Power', B2: 'per year', D2: 5, A3: 'Water', B3: 'per year', D3: 6 }, ['B2:C2', 'B3:C3'])])
  expect(text(merged, 'D2')).toBe('Power')
})

test('a placeholder word still names a row or heads a column when it is a category', () => {
  const status = bookOf([sheet('Main', { A1: 'Status', B1: 'Count', A2: 'Open', B2: 4, A3: 'Pending', B3: 2, A4: 'Closed', B4: 9, C2: '=B3/B2' })])
  expect(text(status, 'B3')).toBe('Pending, Count')
  expect(explain(status, ref('C2'), {}).sentence).toBe('Works out Pending, Count divided by Open, Count.')
  const orders = bookOf([sheet('Main', { A1: 'Item', B1: 'Orders', B2: 'Open', C2: 'Pending', A3: 'North', B3: 1, C3: 2 }, ['B1:C1'])])
  expect(text(orders, 'C3')).toBe('North, Pending')
  const other = bookOf([sheet('Main', { A2: 'Rent', B2: 'n/a', C2: 5, A3: 'Pending', B3: 5 })])
  expect(text(other, 'C2')).toBe('Rent')
  expect(text(other, 'B3')).toBe('Pending')
})

test('a title merged over years does not turn them into data', () => {
  const book = bookOf([sheet('Main', { A1: 'Company X', B1: 'Budget', D1: 'Actual', A2: 'Item', B2: 2026, C2: 2027, D2: 2026, E2: 2027, A3: 'Rent', B3: 1, C3: 2, D3: 3, E3: 4 }, ['B1:C1', 'D1:E1'])])
  expect(text(book, 'B3')).toBe('Rent, Budget, 2026')
  expect(text(book, 'C3')).toBe('Rent, Budget, 2027')
})

test('years marked as actual or estimate head their columns', () => {
  const book = bookOf([sheet('Main', { B1: { value: 2026, numFmt: '0"A"' }, C1: { value: 2027, numFmt: '0"E"' }, A2: 'Rent', B2: 5, C2: 6 })])
  expect(text(book, 'C2')).toBe('Rent, 2027E')
  expect(text(book, 'B2')).toBe('Rent, 2026A')
})

test('two stacked rows of dates with nothing above them still head their columns', () => {
  const day = (value: number) => ({ value, numFmt: 'd mmm yyyy' })
  const book = bookOf([sheet('Main', { A1: 'Period start', B1: day(46023), C1: day(46113), A2: 'Period end', B2: day(46112), C2: day(46203), A3: 'Revenue', B3: 5, C3: 6 })])
  expect(text(book, 'B3')).toBe('Revenue, 31 Mar 2026')
})

test('a missing value among numbers does not name the row', () => {
  for (const word of ['n/a', 'N/A (loss)']) {
    const between = bookOf([sheet('Main', { C2: 5, A3: 'Growth', C3: word, D3: 0.2, C4: 6 })])
    expect([word, text(between, 'D3')]).toEqual([word, 'Growth'])
    // A number on one side is enough.
    expect(text(bookOf([sheet('Main', { A3: 'Growth', C3: word, D3: 0.2, C4: 6 })]), 'D3')).toBe('Growth')
    expect(text(bookOf([sheet('Main', { C2: 5, C3: word, D3: 0.2 })]), 'D3')).toBe(word)
  }
})

test('one blank cell inside a table does not split it', () => {
  const rows = Object.fromEntries(
    ['Asha', 'Bela', 'Chitra', 'Dina'].flatMap((client, i) => {
      const r = i + 2
      return [[`A${r}`, client], [`B${r}`, i % 2 ? 'Dhaka' : 'Khulna'], ...(r === 3 ? [] : [[`C${r}`, r]]), [`D${r}`, 'N/A'], [`E${r}`, r * 10]]
    }),
  )
  const book = bookOf([sheet('Main', { A1: 'Client', B1: 'City', C1: 'Batches', D1: 'Notes', E1: 'People', ...rows })])
  expect(text(book, 'E3')).toBe('Bela, People')
})

test('a placeholder under a year header does not join it', () => {
  const book = bookOf([sheet('Main', { A1: 'Item', B1: 2026, C1: 2027, A2: 'Legacy', B2: 'n/a', C2: 'n/a', A3: 'Revenue', B3: 10, C3: 20 })])
  expect(text(book, 'B3')).toBe('Revenue, 2026')
})

test('the last row of a list of dates does not head the numbers below it', () => {
  const day = (value: number) => ({ value, numFmt: 'd mmm yyyy' })
  const dates = { B2: day(46000), C2: day(46010), B3: day(46020), C3: day(46030), A4: 'Days', B4: 20, C4: 25 }
  const numbered = bookOf([sheet('Main', { A1: 'No', B1: 'Start', C1: 'End', A2: 1, A3: 2, ...dates })])
  expect(text(numbered, 'B4')).toBe('Days, Start')
  const corner = bookOf([sheet('Main', { B1: 'Start', C1: 'End', A2: 'Design', A3: 'Build', ...dates })])
  expect(text(corner, 'B4')).toBe('Days, Start')
  const repeated = bookOf([sheet('Main', { A1: 'Task', B1: 'Start', C1: 'End', D1: 'Start', E1: 'End', A2: 'Design', A3: 'Build', ...dates, D2: day(46040), E2: day(46050), D3: day(46060), E3: day(46070), D4: 5, E4: 6 })])
  expect(text(repeated, 'B4')).toBe('Days, Start')
})

test('a cell used whose formula has no stored result is told apart from an empty one', () => {
  const book = bookOf([sheet('Main', { A1: { formula: 'B1+C1', value: 1 }, B1: '=1+1' })])
  expect(explain(book, ref('A1'), {}).parts.map((p) => [p.ref, p.noResult])).toEqual([['B1', true], ['C1', undefined]])
})

test('describes counts and totals with one test', () => {
  sentences([
    ['COUNTIF(B2:B5,">100")', 'Counts how often a cell from Rent to Power, 2027 is more than 100.'],
    ['COUNTIF(A2:A5,A3)', 'Counts how often a cell from A2 to A5 (Item) matches Item.'],
    ['SUMIF(B2:B5,">100")', 'Adds up the numbers from Rent to Power, 2027, counting only those where the matching cell from Rent to Power, 2027 is more than 100.'],
    ['SUMIF(A2:A5,"Rent",C2:C5)', 'Adds up the numbers from Rent to Power, 2028, counting only those where the matching cell from A2 to A5 (Item) is "Rent".'],
    // Excel stretches the numbers to the shape of the range, so the formula does not show what is added.
    ['SUMIF(A2:A5,"Rent",C2)', null],
    ['SUMIF(A2:A5,"Rent",C2:C4)', null],
    ['COUNTIF(B2:B5,"")', null],
    ['COUNTIF(B2:B5)', null],
  ])
})

test('describes how many cells are filled or hold numbers', () => {
  sentences([
    ['COUNTA(B2:B5)', 'Counts the cells from Rent to Power, 2027 that are not empty.'],
    ['COUNT(B2:B5)', 'Counts the numbers from Rent to Power, 2027.'],
    ['COUNTA(B:B)', 'Counts the cells from all of column B that are not empty.'],
    ['COUNT(B2:B5,C2)', null],
    ['COUNTA(5)', null],
  ])
})

test('says what a test with a star at an end looks for', () => {
  const found = (criterion: string) => explained(`COUNTIF(A2:A5,"${criterion}")`).sentence
  const said = (words: string) => `Counts how often a cell from A2 to A5 (Item) ${words}.`
  expect(found('*en*')).toBe(said('is a text that contains "en"'))
  expect(found('Re*')).toBe(said('is a text that starts with "Re"'))
  expect(found('*nt')).toBe(said('is a text that ends with "nt"'))
  expect(found('<>*en*')).toBe(said('is not a text that contains "en"'))
  expect(found('<>Re*')).toBe(said('is not a text that starts with "Re"'))
  expect(found('<>*nt')).toBe(said('is not a text that ends with "nt"'))
  for (const other of ['*', '**', 'R?nt*', 'R*t', '*R~*', 'Re~*', '=Re*', '>Re*', '*a*b*']) expect([other, found(other)]).toEqual([other, null])
  sentences([
    ['SUMIFS(C2:C5,A2:A5,"R*")', 'Adds up the numbers from Rent to Power, 2028, counting only those where the matching cell from A2 to A5 (Item) is a text that starts with "R".'],
    ['COUNTIFS(A2:A5,"*t",B2:B5,5)', 'Counts the places where the cell from A2 to A5 (Item) is a text that ends with "t" and the matching cell from Rent to Power, 2027 is 5.'],
    ['SUMIF(A2:A5,"*o*",C2:C5)', 'Adds up the numbers from Rent to Power, 2028, counting only those where the matching cell from A2 to A5 (Item) is a text that contains "o".'],
  ])
})

test('a heading adds nothing when its column is the only one with numbers, under this one heading', () => {
  const one = bookOf([sheet('Main', { A1: 'Item', B1: 'Year', C1: 'Note', A2: 'Profit for the year', B2: 5, C2: 'Checked', A3: 'Rent', B3: 1, A4: 'Food', B4: { formula: 'B3*2', value: 2 } })])
  expect(label(one, 'B2')).toEqual({ text: 'Profit for the year', source: 'left' })
  expect(text(one, 'B4')).toBe('Food')
  // A name the reader gave stays as it is.
  expect(label(one, 'B2', { [key(ref('B2'))]: 'Profit, Year' })).toEqual({ text: 'Profit, Year', source: 'corrected' })
  // Without a text beside it, the heading is all the name there is.
  expect(text(bookOf([sheet('Main', { B1: 'Year', B2: 5 })]), 'B2')).toBe('Year')
  // A very large file keeps only some cells, so it cannot tell.
  expect(text({ ...one, big: true }, 'B2')).toBe('Profit for the year, Year')
})

test('a row with one number keeps its heading where another column has numbers', () => {
  const ledger = bookOf([sheet('Main', { A1: 'Item', B1: 'Debit', C1: 'Credit', A2: 'Rent', B2: 5, A3: 'Sales', C3: 7 })])
  expect([text(ledger, 'B2'), text(ledger, 'C3')]).toEqual(['Rent, Debit', 'Sales, Credit'])
})

test('blocks under each other keep their own headings', () => {
  const stacked = bookOf([sheet('Main', { B1: 'Sales', A2: 'North', B2: 1, A3: 'South', B3: 2, A4: 'Total', B4: 3, B6: 'Costs', A7: 'North', B7: 1, A8: 'South', B8: 1, A9: 'Total', B9: 2 })])
  expect([text(stacked, 'B4'), text(stacked, 'B9')]).toEqual(['Total, Sales', 'Total, Costs'])
})

test('a heading that says the same as the row is not said twice', () => {
  const book = bookOf([sheet('Main', { B1: 'Total', C1: 'Other', A2: 'Total', B2: 5, C2: 6 })])
  expect(label(book, 'B2')).toEqual({ text: 'Total', source: 'left' })
  expect(text(book, 'C2')).toBe('Total, Other')
})

// Long sums

/** A sum in A1 of the sheet Sum, over sheets that have a number in B2 and B3. */
function summed(formula: string, extra: Record<string, Content> = {}, sheets = 6, big = false) {
  const others = Array.from({ length: sheets }, (_, i) => sheet(`In ${i + 1}`, { B2: i, B3: { formula: 'B2*1', value: i }, ...extra }))
  return explain({ ...bookOf([sheet('Sum', { A1: `=${formula}`, B2: 1, B3: 2 }), ...others]), big }, ref('A1', 'Sum'), {}).sentence
}
const each = (n: number, of: (name: string) => string) => Array.from({ length: n }, (_, i) => of(`'In ${i + 1}'`)).join(',')

test('a sum of many cells and ranges says how many cells it adds up', () => {
  // More than 500 characters.
  expect(summed(`SUM(${each(198, (s) => `${s}!B2`)})`, {}, 198)).toBe('Adds up 198 cells on 198 sheets.')
  expect(summed(`SUM(${each(6, (s) => `${s}!B2:B3`)})`)).toBe('Adds up 12 cells on 6 sheets.')
  expect(summed('SUM(B2,B3,C2,C3,D2,D3)', { C2: 1 })).toMatch(/^Adds up 6 cells in 6 places\./)
  expect(summed("SUM('In 1'!B2,'In 1'!B3,'In 1'!C2,'In 1'!C3,'In 1'!D2,'In 1'!D3)")).toMatch(/^Adds up 6 cells in 6 places on sheet In 1\./)
})

test('a sum of a block says which block', () => {
  const block = Object.fromEntries(['B', 'C', 'D', 'E'].flatMap((c) => Array.from({ length: 10 }, (_, i) => [`${c}${i + 2}`, 1])))
  expect(explain(bookOf([sheet('Main', { A1: '=SUM(B2:E11)', ...block })]), ref('A1'), {}).sentence).toBe('Adds up 40 cells in B2:E11.')
  expect(summed("SUM('In 1'!B2:C3)", { C2: 1, C3: 1 })).toBe('Adds up 4 cells in B2:C3 on sheet In 1.')
  expect(summed("SUM('In 1:In 3'!B2)")).toBe('Adds up 3 cells on 3 sheets.')
})

test('a sum says when some of the cells it names are empty', () => {
  expect(summed(`SUM(${each(6, (s) => `${s}!B2:B4`)})`)).toBe('Adds up 18 cells on 6 sheets. 6 of them are empty.')
  expect(summed("SUM('In 1'!B2:C3)")).toBe('Adds up 4 cells in B2:C3 on sheet In 1. 2 of them are empty.')
  expect(summed("SUM('In 1'!B2:B4)")).toMatch(/^Adds up 3 cells: .*\. 1 of them is empty\.$/)
  expect(summed("SUM('In 1'!D2:E3)")).toBe('Adds up 4 cells in D2:E3 on sheet In 1. All of them are empty.')
  // A big file does not keep all its cells, so it cannot tell.
  expect(summed(`SUM(${each(6, (s) => `${s}!B2:B4`)})`, {}, 6, true)).toBe('Adds up 18 cells on 6 sheets.')
})

const AGAIN = 'Some are named more than once, so they are added more than once.'
/** A sum in H10 of the sheet Main. */
const inMain = (formula: string, cells: Record<string, Content> = {}) => explain(bookOf([sheet('Main', { ...cells, H10: `=${formula}` })]), ref('H10'), {}).sentence

test('a sum counts each cell once, and says when some are added more than once', () => {
  expect(inMain('SUM(A1,A1,A1,A1,A1,A1)', { A1: 1 })).toBe(`Adds up 1 cell. ${AGAIN}`)
  expect(inMain('SUM(C1:C3,C1:C3,C1:C3,C1:C3,C1:C3,A1)', { A1: 1 })).toBe(`Adds up 4 cells. ${AGAIN} 3 of them are empty.`)
  expect(inMain('SUM(A1:B3,A2:C4,A1,A1,A1,A1)', Object.fromEntries(['A1', 'B1', 'A2', 'B2', 'C2', 'A3', 'B3', 'C3', 'A4', 'B4', 'C4'].map((a) => [a, 1])))).toBe(`Adds up 11 cells. ${AGAIN}`)
  // A short sum names its cells, and says it too.
  expect(inMain('SUM(A1,A1)', { A1: 1 })).toBe(`Adds up A1 and A1. ${AGAIN}`)
})

test('a sum says which of its cells add nothing', () => {
  expect(inMain('SUM(A1:B2)', { A1: 'x', A2: 'y', B1: '7', B2: 'z' })).toBe('Adds up 4 cells in A1:B2. All of them hold no number, so they add nothing.')
  expect(inMain('SUM(A1:B2)', { A1: 'x', A2: true, B1: 5 })).toBe('Adds up 4 cells in A1:B2. 3 of them hold no number, so they add nothing.')
  // A cell with an error is not one that adds nothing.
  expect(inMain('SUM(A1:B2)', { A1: { error: '#N/A' }, A2: false, B1: 5, B2: 1 })).toBe('Adds up 4 cells in A1:B2. 1 of them holds no number, so it adds nothing.')
  expect(inMain('SUM(A1:A3)', { A1: 'x', A2: 1, A3: 2 })).toMatch(/^Adds up 3 cells: .*\. 1 of them holds no number, so it adds nothing\.$/)
  expect(inMain('SUM(A1)', { A1: 'x' })).toBe('Adds up 1 cell: A1. It holds no number, so it adds nothing.')
})

test('a sum of whole columns stays fast', () => {
  const cells = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`A${i + 1}`, 1]))
  const started = performance.now()
  expect(inMain('SUM(A:A)', cells)).toBe('Adds up all of column A.')
  expect(inMain('SUM(A:A,B:B,C:C,D:D,E:E,A1)', cells)).toBe(`Adds up whole columns or rows and other cells. ${AGAIN}`)
  expect(performance.now() - started).toBeLessThan(2000)
})

test('a long sum with whole columns gives no count of cells', () => {
  expect(summed(`SUM(${each(6, (s) => `${s}!B:B`)})`)).toBe('Adds up whole columns or rows on 6 sheets.')
  expect(summed('SUM(B:B,C2,C3,D2,D3,E2)')).toBe('Adds up whole columns or rows and other cells.')
})

test('a long formula that is not a plain sum has no sentence', () => {
  const many = each(6, (s) => `${s}!B2`)
  expect(summed(`SUM(${many})*2`)).toBeNull()
  expect(summed(`SUM(${many},1+1)`)).toBeNull()
  expect(summed(`SUM(${many},ABS(B2))`)).toBeNull()
  expect(summed(`MAX(${each(198, (s) => `${s}!B2`)})`, {}, 198)).toBeNull()
})

test('a column of formulas without stored results is a column with numbers', () => {
  const ledger = bookOf([sheet('Main', { B1: 'Debit', C1: 'Credit', A2: 'Rent', B2: 5, A3: 'Sales', C3: '=B2*2' })])
  expect(text(ledger, 'B2')).toBe('Rent, Debit')
})

test('names are found quickly among many', () => {
  const names = Array.from({ length: 2000 }, (_, i) => ({ name: `Name_${i}`, ref: 'Main!$B$1' }))
  const main = sheet('Main', { B1: 1, C1: '=B1/Name_1999' })
  const book = bookOf([main], names)
  const cell = main.cells.find((c) => c.col === 3)!
  const started = performance.now()
  for (let i = 0; i < 40_000; i++) treeOf(book, ref('C1'), cell, true)
  expect(performance.now() - started).toBeLessThan(2500)
  expect(treeOf(book, ref('C1'), cell, true)).toMatchObject({ type: 'pair', b: { type: 'ref' } })
}, 30_000)
