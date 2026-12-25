import { expect, test } from 'vitest'
import { key, type MainResult } from '../../src/types'
import { markFor, watchedIn } from '../../src/ui/watch'

const ref = (row: number) => ({ sheet: 'S', row, col: 2 })
const main = [1, 2].map((row): MainResult => ({ ref: ref(row), name: `R${row}`, found: true, value: '1', trust: 'matched' }))

test('the main results are watched until they are taken off, and others can be added', () => {
  expect(watchedIn({}, main)).toEqual([ref(1), ref(2)])
  expect(watchedIn({ [key(ref(1))]: 'no', [key(ref(9))]: 'yes' }, main)).toEqual([ref(2), ref(9)])
  // A main result is told once, and what is not a cell is left out.
  expect(watchedIn({ [key(ref(1))]: 'yes', nonsense: 'yes', '[1,2,3]': 'yes', [key(ref(8))]: 'no' }, main)).toEqual([ref(1), ref(2)])
})

test('only what differs from the start is stored', () => {
  expect([markFor(key(ref(1)), false, main), markFor(key(ref(1)), true, main), markFor(key(ref(9)), true, main), markFor(key(ref(9)), false, main)]).toEqual(['no', '', 'yes', ''])
})
