import { expect, test } from 'vitest'
import { breaksInExcel, listFunctions, listRefs, shiftFormula, toPattern } from '../../src/package/refs'
import type { RawBook, RawSheet } from '../../src/types'

const sheet = (name: string, tables: RawSheet['tables'] = []): RawSheet => ({
  name, path: '', hidden: false, cells: [], merges: [], dataTables: [], tables, rowCount: 0, colCount: 0, columns: [], sheetLinks: [],
})
const book: RawBook = {
  big: false, cellCount: 0, externalLinks: [], otherRefs: [], rulesPick: false, hasMacros: false, date1904: false, fingerprint: '',
  sheets: [sheet('Main', [{ name: 'Sales', ref: 'B2:D10', columns: ['Item', 'Unit [each]', 'Total'], headerRows: 1, totalsRows: 1 }]), sheet('Q1 2024'), sheet("Bob's"), sheet('হিসাব')],
  names: [
    { name: 'Rate', ref: "'Q1 2024'!$B$3" },
    { name: 'Rate', sheet: 'Main', ref: 'Main!$C$4' },
    { name: 'Loop', ref: 'Loop+Main!$A$1' },
    { name: 'YEAR2024', ref: 'Main!$A$9' },
    { name: 'Above', ref: 'Main!A1048576' },
  ],
}
const area = (sheet: string, r1: number, c1: number, r2 = r1, c2 = c1) => ({ sheet, r1, c1, r2, c2 })

test('shifts relative parts and keeps fixed ones', () => {
  expect(shiftFormula('A1+$B$2+Sheet2!C$3', 1, 1)).toBe('B2+$B$2+Sheet2!D$3')
  expect(shiftFormula('SUM(A1:B2,A:A,$A:B,1:1,$1:2)', 2, 1)).toBe('SUM(B3:C4,B:B,$A:C,3:3,$1:4)')
})

test('leaves everything that only looks like a cell alone', () => {
  for (const f of ['"A1 ""B2"" C3"', 'LOG10(5)', "'Q1 2024'!$A$1", "'A1 and B2'!#REF!", 'YEAR2024*2', 'XFE1+A1048577', '1E5+2.5E-3', 'Sales[A1]', '#N/A', 'Table1[[#This Row],[B2]]'])
    expect(shiftFormula(f, 1, 1)).toBe(f)
  expect(shiftFormula("'Q1 2024'!A1&\"A1\"", 1, 0)).toBe("'Q1 2024'!A2&\"A1\"")
  expect(shiftFormula('হিসাব!A1', 1, 0)).toBe('হিসাব!A2')
})

test('a shift off the sheet becomes #REF!', () => {
  expect(shiftFormula('A1+B2', -1, 0)).toBe('#REF!+B1')
  expect(shiftFormula('Main!XFD1', 0, 1)).toBe('Main!#REF!')
})

test('copied formulas share a pattern and different ones do not', () => {
  expect(toPattern('A1*2', 1, 2)).toBe(toPattern('A2*2', 2, 2))
  expect(toPattern('A1*$D$1', 1, 2)).toBe(toPattern('B1*$D$1', 1, 3))
  expect(toPattern('A1*2', 1, 2)).not.toBe(toPattern('A1*2', 2, 2))
  expect(toPattern('$A$1', 1, 2)).not.toBe(toPattern('A1', 1, 2))
  expect(toPattern('A1', 1, 2)).not.toBe(toPattern('"RC[-1]"', 1, 2))
})

test('lists cells, ranges, whole columns and rows', () => {
  expect(listRefs('A1+$B$2:C4', 'Main', book)).toEqual([area('Main', 1, 1), area('Main', 2, 2, 4, 3)])
  expect(listRefs('SUM(A:B)+SUM(3:4)', 'Main', book)).toEqual([area('Main', 1, 1, 1048576, 2), area('Main', 3, 1, 4, 16384)])
  expect(listRefs('SUM(C4:B2)', 'Main', book)).toEqual([area('Main', 2, 2, 4, 3)])
  expect(listRefs('"A1"&LOG10(5)', 'Main', book)).toEqual([])
})

test('resolves sheet names whatever their case, quotes or script', () => {
  expect(listRefs("'q1 2024'!A1+'Bob''s'!B2+হিসাব!C3", 'Main', book)).toEqual([area('Q1 2024', 1, 1), area("Bob's", 2, 2), area('হিসাব', 3, 3)])
  expect(listRefs("SUM('Main:Bob''s'!A1)", 'হিসাব', book)).toEqual([area('Main', 1, 1), area('Q1 2024', 1, 1), area("Bob's", 1, 1)])
})

test('skips other workbooks and sheets that do not exist', () => {
  expect(listRefs("[1]Main!A1+'[2]Q1 2024'!A1+Gone!A1", 'Main', book)).toEqual([])
})

test('resolves names, nearest scope first, and survives a name that uses itself', () => {
  expect(listRefs('rate', 'Main', book)).toEqual([area('Main', 4, 3)])
  expect(listRefs('Rate', "Bob's", book)).toEqual([area('Q1 2024', 3, 2)])
  expect(listRefs('Main!Rate', "Bob's", book)).toEqual([area('Main', 4, 3)])
  expect(listRefs('YEAR2024', "Bob's", book)).toEqual([area('Main', 9, 1)])
  expect(listRefs('Loop', 'Main', book)).toEqual([area('Main', 1, 1)])
})

test('resolves the parts of a table', () => {
  const at = { row: 5, col: 9 }
  const cases: [string, ReturnType<typeof area>[]][] = [
    ['SUM(Sales[Total])', [area('Main', 3, 4, 9, 4)]],
    ['ROWS(Sales)', [area('Main', 3, 2, 9, 4)]],
    ["Sales[[#This Row],[Unit '[each']]]", [area('Main', 5, 3)]],
    ['SUM(Sales[[Item]:[Total]])', [area('Main', 3, 2, 9, 4)]],
    ['ROWS(Sales[#All])', [area('Main', 2, 2, 10, 4)]],
    ['Sales[[#Headers],[Item]]', [area('Main', 2, 2)]],
    ['Sales[[#Totals],[Total]]', [area('Main', 10, 4)]],
    ['Sales[[#Headers],[#Data],[Item]]', [area('Main', 2, 2, 9, 2)]],
    ['Sales[Missing]', []],
  ]
  for (const [f, expected] of cases) expect([f, listRefs(f, "Bob's", book, at)]).toEqual([f, expected])
  expect(listRefs('Sales[[#This Row],[Item]]', 'Main', book)).toEqual([area('Main', 3, 2, 9, 2)])
})

test('a broken reference is not a cell', () => {
  expect(listRefs('#REF!A1+SUM(#REF!$B$2:$B$9)+#REF!Rate+Main!#REF!', 'Main', book)).toEqual([])
  expect(shiftFormula('#REF!A1+A1', 1, 0)).toBe('#REF!A1+A2')
})

test('gives up on text far longer than any formula instead of hanging', () => {
  const started = performance.now()
  expect(listRefs("'".repeat(80_000), 'Main', book)).toEqual([])
  expect(performance.now() - started).toBeLessThan(100)
})

test('[0] means this workbook', () => {
  expect(listRefs('[0]!Rate', '', book)).toEqual([area('Q1 2024', 3, 2)])
  expect(listRefs('[0]Main!A1', '', book)).toEqual([area('Main', 1, 1)])
})

test('a name written relative to its cell moves with the formula, around the edge of the sheet', () => {
  expect(listRefs('Above', 'Main', book, { row: 5, col: 3 })).toEqual([area('Main', 4, 3)])
})

test('keeps joiners inside Bangla sheet names', () => {
  const name = 'র\u200d্যাব'
  expect(listRefs(`${name}!A1`, 'x', { ...book, sheets: [sheet(name)], names: [] })).toEqual([area(name, 1, 1)])
})

test('joins references with a colon between them into the block they enclose', () => {
  const block = area('Main', 1, 1, 5, 1)
  for (const f of ['SUM(Main!A1:Main!A5)', 'SUM(A1:(A5))', 'SUM((A1):A5)', 'SUM(A1:A2:A5)', 'SUM(A1 : A5)', 'SUM(A5:A3:A1)', 'SUM(A1:INDEX(A2:A5,2))', 'SUM(INDEX(A2:A5,2):A1)'])
    expect([f, listRefs(f, 'Main', book)]).toEqual([f, expect.arrayContaining([block])])
  expect(listRefs('A1+A5', 'Main', book)).not.toContainEqual(block)
  expect(listRefs('IF(A1,A3,A5)', 'Main', book)).not.toContainEqual(block)
})

test('a function before the colon can end anywhere in its own references', () => {
  const cases: [string, ReturnType<typeof area>][] = [
    ['MAX(INDEX(A1:A6,D1):C6)', area('Main', 1, 1, 6, 4)],
    ['SUM(INDEX(A1:A9,MATCH(1,B1:B9)):F5)', area('Main', 1, 1, 9, 6)],
    ['SUM(IF(H1,A1,A9):F9)', area('Main', 1, 1, 9, 8)],
  ]
  for (const [f, block] of cases) expect([f, listRefs(f, 'Main', book)]).toEqual([f, expect.arrayContaining([block])])
})

test('knows the formulas that read more than their references show', () => {
  const moving = (f: string) => listFunctions(f, 'Main', book).moving
  for (const f of ['SUM(_xlfn.ANCHORARRAY(D1))', 'DSUM(A1:B4,"y",E1:E2)', 'DGET(A1:B4,"y",E1:E2)', 'DVARP(A1:B4,1,E1:E2)', 'OFFSET(A1,1,1)', '_xlfn.LET(r,B1,SUMIF(A1:A3,">0",r))']) expect([f, moving(f)]).toEqual([f, true])
  for (const f of ['SUM(A1:A3)', 'SUMIF(A1:A3,1,B1)', 'DATE(A1,1,1)', 'DAYS(A1,A2)', 'DDB(A1,A2,A3,A4)', '_xlfn.LET(r,B1,r+1)']) expect([f, moving(f)]).toEqual([f, false])
})

test('SUMIF and AVERAGEIF read as many cells as their first range has', () => {
  const sum = (f: string) => listRefs(f, 'Main', book)
  expect(sum('SUMIF(A1:A6,">0",B1)')).toContainEqual(area('Main', 1, 2, 6, 2))
  expect(sum('1+AVERAGEIF($A$1:$C$6,"a,)",Main!B2:B3)*2')).toContainEqual(area('Main', 2, 2, 7, 4))
  expect(sum('SUM(SUMIF(A1:A6,{"x","y"},B1),C9)')).toContainEqual(area('Main', 1, 2, 6, 2))
  expect(sum('SUMIF(A1:A6,IF(D1,E1,E2),INDEX(B1:B9,2))')).toContainEqual(area('Main', 1, 2, 14, 2))
  expect(sum('SUMIF(INDEX(A1:A2,1):A3,">0",F20)')).toContainEqual(area('Main', 20, 6, 22, 6))
  expect(sum('SUMIF(A1:INDEX(B5:B9,2),">0",F20)')).toContainEqual(area('Main', 20, 6, 28, 7))
  // Ranges of one size stay as they are, and other arguments are left alone.
  expect(sum('SUMIF(A1:A6,D1,B1:B6)').filter((a) => a.r2 > 6 || (a.c1 === 4 && a.r2 > 1))).toEqual([])
  expect(sum('SUMIF(A:A,D1,B:B)')).toContainEqual(area('Main', 1, 2, 1048576, 2))
  expect(listFunctions('_xlfn.LET(_xlpm.r,B1,SUMIF(A1:A6,1,_xlpm.r))', 'Main', book).moving).toBe(true)
})

test('LOOKUP reads on past a result range that is shorter than the range it searches, as real Excel does', () => {
  const refs = (f: string) => listRefs(f, 'Main', book)
  // Excel gave A3 for the first and C1 for the second, so both directions count.
  expect(refs('LOOKUP(6,Q1:Q6,A1:A2)')).toEqual(expect.arrayContaining([area('Main', 1, 1, 6, 1)]))
  expect(refs('LOOKUP(6,Q1:Q6,A1)')).toEqual(expect.arrayContaining([area('Main', 1, 1, 6, 1), area('Main', 1, 1, 1, 6)]))
  expect(refs('LOOKUP(D1,{0,60,70},B1)')).toEqual(expect.arrayContaining([area('Main', 1, 2, 3, 2), area('Main', 1, 2, 1, 4)]))
  // Long enough already, or without a third range: nothing is added.
  expect(refs('LOOKUP(6,Q1:Q6,A1:A6)')).toEqual([area('Main', 1, 17, 6, 17), area('Main', 1, 1, 6, 1)])
  expect(refs('LOOKUP(6,Q1:R6)')).toEqual([area('Main', 1, 17, 6, 18)])
  expect(refs('LOOKUP(2,1/(A1:A9<>""),B1:B9)')).toEqual([area('Main', 1, 1, 9, 1), area('Main', 1, 2, 9, 2)])
  expect(listFunctions('_xlfn.LET(_xlpm.r,B1,LOOKUP(6,Q1:Q6,_xlpm.r))', 'Main', book).moving).toBe(true)
})

test('knows which functions need a mark, and which LOOKUPs cannot be followed', () => {
  const used = (f: string) => listFunctions(f, 'Main', book)
  for (const name of ['SECH', 'IMCOSH', 'IMSINH', 'REGEXEXTRACT', 'GROUPBY', 'PIVOTBY', 'RANDARRAY', 'SINGLE']) {
    expect([name, breaksInExcel(used(`${name}(A1)`).functions)]).toEqual([name, true])
    expect([name, breaksInExcel(used(`_xlfn.${name}(A1)`).functions)]).toEqual([name, false])
  }
  // Real Excel reads these without the second mark.
  expect(breaksInExcel(used('_xlfn.SORT(A1:A9)').functions)).toBe(false)
  expect(used('LOOKUP(9,_xlfn.SEQUENCE(9),B1)').moving).toBe(true)
  expect(used('LOOKUP(9,A1:A9,B1:B9)').moving).toBe(false)
})

test('tells a LOOKUP that may read past its result range from the usual forms', () => {
  const short = (f: string) => listFunctions(f, 'Main', book).functions.has('LOOKUP past its result range')
  for (const f of ['LOOKUP(D1,Q1:Q9,A1:A2)', 'LOOKUP(D1,INDIRECT("Q1:Q9"),A1:A2)', 'LOOKUP(D1,OFFSET(Q1,0,0,9),A1:A5)', '_xlfn.LET(_xlpm.q,Q1:Q9,LOOKUP(D1,_xlpm.q,A1:A2))', 'LOOKUP(D1,_xlfn.TEXTSPLIT(B1,","),A1:A2)', 'LOOKUP(D1,Q1:INDEX(Q1:Q9,5),A1:A2)', 'LOOKUP(D1,(Q1):(Q9),A1:A2)', 'LOOKUP(D1,{1,2,3},A1:A2)', 'LOOKUP(D1,Q1:Q9,INDEX(A1:A9,1))'])
    expect([f, short(f)]).toEqual([f, true])
  for (const f of ['LOOKUP(D1,Q1:Q9,A1:A9)', 'LOOKUP(D1,Q1:R9)', 'LOOKUP(2,1/(A1:A9<>""),B1:B9)', 'LOOKUP(2,1/(Q1:Q9=G5),A1:A9)', 'LOOKUP(2,1/((Q1:Q9=G5)*(R1:R9=H20)),A1:A9)', 'LOOKUP(2^15,SEARCH(R1:R9,F40),A1:A9)', 'LOOKUP(2,1/ISNUMBER(SEARCH(R1:R9,F40)),A1:A9)', 'LOOKUP(D1,Q:Q,A:A)', 'LOOKUP(9,SEARCH(R1:R9,F40),A1:A9)&LOOKUP(9,SEARCH(R1:R9,F41),A1:A9)', 'LOOKUP(D1,{0,60},{"F","D"})', '_xlfn.LET(_xlpm.q,1,_xlpm.q)', 'SUM(OFFSET(A1,1,1))'])
    expect([f, short(f)]).toEqual([f, false])
})

test('a LOOKUP whose range is a name that calculates it cannot be compared', () => {
  const named: RawBook = { ...book, names: [...book.names, { name: 'Res', ref: 'IF(Main!$G$5=2,Main!$A$1:$A$2,Main!$A$1:$A$9)' }, { name: 'Plain', ref: 'Main!$A$1:$A$9' }] }
  const short = (f: string) => listFunctions(f, 'Main', named).functions.has('LOOKUP past its result range')
  expect(['LOOKUP(D1,Q1:Q9,Res)', 'LOOKUP(D1,Q1:Q9,Plain)'].map(short)).toEqual([true, false])
})
