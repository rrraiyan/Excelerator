import { beforeEach, expect, test, vi } from 'vitest'
import { planTour, wayFrom } from '../../src/ui/way'
import { cafeWorkbook } from '../fixtures/cafe'
import { ask } from '../fixtures/example'
import { type FixtureCell, makeXlsx, type FixtureSheet } from '../fixtures/make'

beforeEach(() => vi.resetModules())
const plan = async (file: Uint8Array<ArrayBuffer>) => {
  vi.resetModules()
  const client = await ask(file)
  const { steps, result, typed } = await planTour(client, client.overview)
  return [steps, result?.name, typed?.name, typed?.trail.length]
}
const made = (...cells: Record<string, FixtureCell>[]) => makeXlsx(cells.map((cells, i): FixtureSheet => ({ name: `S${i + 1}`, cells })))
const v = (value: FixtureCell['value']) => ({ value })
const f = (formula: string, value: FixtureCell['value']) => ({ formula, value })

test('the example has all four steps, down to a typed number', async () => {
  const [steps, result, typed, length] = await plan(cafeWorkbook())
  expect([steps, result, typed]).toEqual([['result', 'follow', 'try', 'checks'], 'Profit for the year', 'Customers a day, Jan'])
  expect(length).toBeLessThanOrEqual(9)
})

test('the tour starts at a result that leads to a number that can be tried', async () => {
  // The first result comes from a date, the second from a zero, the third from a price in a long list.
  const list = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`D${i + 5}`, v(i + 1)]))
  expect(await plan(made({ A1: v('Late'), B1: f('TODAY()-40000', 1), A2: v('None'), B2: f('C2*2', 0), C2: v(0), A3: v('Prices'), B3: f('SUM(D5:D44)', 820), ...list }))).toEqual([['result', 'follow', 'try', 'checks'], 'Prices', 'D5', 3])
})

test('steps that a file cannot do are left out', async () => {
  // Nothing can be tried, as no result was the same.
  expect(await plan(made({ A1: v('Price'), B1: v(2), A2: v('Twice'), B2: f('B1*2', 9) }))).toEqual([['result', 'follow', 'checks'], 'Twice', 'Price', 2])
  // A result that comes from no typed number.
  expect(await plan(made({ A1: v('Sum'), B1: f('1+1', 2) }))).toEqual([['result', 'checks'], 'Sum', undefined, undefined])
  // No main results, but numbers that can be tried.
  const cells: Record<string, FixtureCell> = { A1: v('Item'), B1: v('Cost'), C1: v('With tax'), F1: v('Spare'), G1: v(5) }
  for (let row = 2; row <= 40; row++) Object.assign(cells, { [`A${row}`]: v(`Item ${row}`), [`B${row}`]: v(row), [`C${row}`]: f(`B${row}*2`, row * 2) })
  expect(await plan(made(cells))).toEqual([['try', 'checks'], undefined, 'Item 2', 1])
  // Only the checks are left, and that is no tour.
  expect(await plan(made({ A1: v('Price'), B1: v(2) }))).toEqual([[], undefined, undefined, undefined])
})

test('the way stops after eight steps, and goes on from where the person is', async () => {
  // The result stands on a sheet of its own, one step from the end of the chain.
  const chain = (length: number) => [{ A1: v('Start'), B1: v(3), ...Object.fromEntries(Array.from({ length }, (_, i) => [`B${i + 2}`, f(`B${i + 1}+1`, i + 4)])) }, { A1: v('End'), B1: f(`S1!B${length + 1}*1`, length + 3) }]
  expect((await plan(made(...chain(7))))[0]).toEqual(['result', 'follow', 'try', 'checks'])
  expect((await plan(made(...chain(8))))[0]).toEqual(['result', 'checks'])
  vi.resetModules()
  const client = await ask(made(...chain(9)))
  const step = (row: number) => ({ area: { sheet: 'S1', r1: row, c1: 2, r2: row, c2: 2 } })
  const way = await wayFrom(client, [step(10), step(9), step(8)])
  expect(way!.trail).toHaveLength(10)
  expect(way!.trail.slice(0, 3)).toEqual([step(10), step(9), step(8)])
})

test('a way that goes in a circle ends', async () => {
  expect((await plan(made({ A1: v('Round'), B1: f('B2+1', 1), B2: f('B1*0', 0), A3: v('End'), B3: f('B1*1', 1) })))[0]).toEqual(['result', 'checks'])
})

test('a slow worker does not hold the file back', async () => {
  const client = await ask(cafeWorkbook())
  let time = 0
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => (time += 600))
  const { steps } = await planTour(client, client.overview)
  spy.mockRestore()
  expect(steps).toEqual(['result', 'checks'])
})

test('what goes wrong while the tour is planned does not keep the file from opening, and Cancel still ends it', async () => {
  const client = await ask(cafeWorkbook())
  const failing = (error: Error) => ({ ...client, cell: () => Promise.reject(error) })
  expect((await planTour(failing(new Error('out of memory')), client.overview)).steps).toEqual(['result', 'checks'])
  await expect(planTour(failing(new DOMException('Cancelled', 'AbortError')), client.overview)).rejects.toThrow('Cancelled')
})

test('an answer that does not come does not hold the file back', async () => {
  const client = await ask(cafeWorkbook())
  const never = () => new Promise<never>(() => {})
  expect((await planTour({ ...client, cell: never }, client.overview)).steps).toEqual(['result', 'checks'])
  expect((await planTour({ ...client, rows: never }, { ...client.overview, main: [] })).steps).toEqual([])
})
