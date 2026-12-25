import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { cafeWorkbook } from '../fixtures/cafe'
import { ask, exampleOf, written } from '../fixtures/example'

const file = cafeWorkbook()
const example = await ask(file)

test('the café example is what its script makes, the same each time', () => {
  expect(Buffer.from(cafeWorkbook()).equals(Buffer.from(file))).toBe(true)
  expect(readFileSync('public/cafe.xlsx').equals(Buffer.from(file))).toBe(true)
})

test('the example opens whole: results we confirm, and the three things its checks are there to find', () => {
  const { overview } = example
  expect(overview.results).toEqual({ matched: overview.formulas })
  expect(overview.level).toBe('look-only')
  expect(overview.main!.map((r) => [r.name, r.value])).toEqual([
    ['Profit for the year', '49,032.19'],
    ['Kept from each 1.00 of sales', '0.15'],
    ['Average profit a month', '4,086.02'],
    ['Loan left in December', '36,000.00'],
  ])
  expect(overview.things.map((t) => t.title)).toEqual([
    '1 cell on sheet Old prices shows the error #DIV/0!',
    'Cake, Aug on sheet Sales is a typed number where the cells around it use a formula',
    'The sheet Old prices is not linked to the others',
  ])
})

test('the numbers on the first page are those of the example', async () => {
  expect(readFileSync('src/ui/example.json', 'utf8').replace(/\r/g, '')).toBe(written(await exampleOf(example)))
})
