import { expect, test } from 'vitest'
import { grouped } from '../../src/analysis/groups'
import { areaAddress } from '../../src/analysis/labels'
import { buildGraph } from '../../src/engine/graph'
import { parseArea } from '../../src/package/refs'
import type { RawBook } from '../../src/types'

const ref = (address: string, sheet = 'S') => {
  const { r1: row, c1: col } = parseArea(sheet, address)!
  return { sheet, row, col }
}
const cells = (sheet: string, ...at: [number, number][]) => at.map(([row, col]) => ({ sheet, row, col }))
const told = (refs: ReturnType<typeof cells>, same: (r: (typeof refs)[number]) => string = () => '') => grouped(refs, same).map((a) => `${a.sheet}!${areaAddress(a)}`)
const block = (sheet: string, r1: number, c1: number, r2: number, c2: number) => cells(sheet, ...Array.from({ length: (r2 - r1 + 1) * (c2 - c1 + 1) }, (_, i) => [r1 + Math.floor(i / (c2 - c1 + 1)), c1 + (i % (c2 - c1 + 1))] as [number, number]))

test('cells side by side make one group, and rows stay apart', () => {
  expect(told(block('S', 5, 2, 6, 13))).toEqual(['S!B5:M5', 'S!B6:M6'])
  expect(told(block('S', 2, 2, 13, 3))).toEqual(['S!B2:B13', 'S!C2:C13'])
  expect(told(cells('S', [1, 1], [1, 3]))).toEqual(['S!A1', 'S!C1'])
  expect(told([])).toEqual([])
})

test('a neighbour that is worked out another way stands on its own', () => {
  expect(told(block('S', 4, 2, 9, 2), ({ row }) => (row < 7 ? 'same' : String(row)))).toEqual(['S!B4:B6', 'S!B7', 'S!B8', 'S!B9'])
})

test('each sheet is grouped its own way, in the order given', () => {
  expect(told([...block('B', 1, 1, 9, 1).reverse(), ...block('A', 1, 1, 1, 9)])).toEqual(['B!A1:A9', 'A!A1:I1'])
})

test('the formulas that use a cell directly, by itself or in a block, and what they fill', () => {
  const formulas: Record<string, string> = { B1: 'A1*2', B2: 'SUM(A1:A9)', B3: 'B1+1', B4: 'SUM(A:CZ)', C1: 'A1:A2*2' }
  const made = Object.entries(formulas).map(([address, formula]) => ({ ...ref(address), value: 1, formula, ...(address === 'C1' && { arrayRef: 'C1:C2' }) }))
  const all = [...['A1', 'A2'].map((address) => ({ ...ref(address), value: 1 })), ...made, { ...ref('C2'), value: 1, arrayRef: 'C1:C2' }]
  const graph = buildGraph({
    big: false, cellCount: 0, names: [], externalLinks: [], otherRefs: [], rulesPick: false, hasMacros: false, date1904: false, fingerprint: '',
    sheets: [{ name: 'S', path: '', hidden: false, cells: all.map(({ sheet: _, ...cell }) => cell), merges: [], dataTables: [], tables: [], rowCount: 9, colCount: 3, columns: [], sheetLinks: [] }],
  } satisfies RawBook)
  const readers = (address: string) => graph.readers(ref(address, 'S')).map(({ row, col }) => `${row},${col}`).sort()
  expect(readers('A1')).toEqual(['1,2', '1,3', '2,2', '2,3', '4,2'])
  expect(readers('B1')).toEqual(['3,2', '4,2'])
  expect(readers('A9')).toEqual(['2,2', '4,2'])
  expect(graph.readers(ref('A1', 'Gone'))).toEqual([])
  expect([graph.timesNamed(ref('A1', 'S')), graph.timesNamed(ref('A2', 'S'))]).toEqual([1, 0])
})
