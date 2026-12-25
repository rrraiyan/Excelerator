import { expect, test } from 'vitest'
import type { Breakdown, Line, Overview, Sign } from '../../src/types'
import { headingOf } from '../../src/ui/Breakdown'
import { shared } from '../../src/ui/grid'
import { counted, listedUpTo, mostLinked, stated, UNSEEN } from '../../src/ui/words'

const of = (given: Partial<Overview>) => shared({ level: 'full', formulas: 2, results: {}, ...given } as Overview)

test('a state is said once only when every result has it and it is not "same as Excel"', () => {
  expect(of({ results: { unchecked: 2 } })).toBe('unchecked')
  expect(of({ results: { mismatch: 2 } })).toBe('mismatch')
  expect(of({ results: { matched: 2 } })).toBeUndefined()
  expect(of({ results: { matched: 1, mismatch: 1 } })).toBeUndefined()
  expect(of({ results: { unchecked: 1, nostored: 1 } })).toBeUndefined()
  // A big book never checks, but with no formulas there is nothing to say it of.
  expect(of({ level: 'big' })).toBe('unchecked')
  expect(of({ level: 'big', formulas: 0 })).toBeUndefined()
})

test('the words of a state stand on their own, and are counted', () => {
  expect(stated('matched')).toBe('Same as Excel when we worked it out again')
  expect(stated('mismatch')).toBe('We could not confirm this. You see the result from Excel.')
  expect(stated('nostored')).toBe('The file holds no result for this.')
  expect(stated('unchecked')).toBe('Not checked')
  expect(stated('random')).toContain('May change by itself')
  expect(counted('matched', 1200, 1500)).toBe('1,200 of 1,500 results are the same as in Excel.')
  expect(counted('mismatch', 2, 5)).toBe('We could not confirm 2 results. You see the ones from Excel.')
  expect(counted('random', 1, 5)).toBe('1 result may change by itself, because it uses random numbers or today’s date. We did not compare it.')
  expect(counted('nostored', 2, 5)).toBe('2 results are missing in the file.')
  expect(counted('unchecked', 1, 1)).toBe('1 result was not checked.')
})

test('a long list of names is counted', () => {
  expect(listedUpTo(['A'], 2)).toBe('A')
  expect(listedUpTo(['A', 'B', 'C'], 3)).toBe('A, B and C')
  expect(listedUpTo(['A', 'B', 'C', 'D'], 2)).toBe('A, B and 2 more')
})

test('the sheet chosen first has the most sheets linked to it, not the most links', () => {
  const sheets = ['A', 'B', 'C', 'D'].map((name) => ({ name })) as Overview['sheets']
  const links = [{ from: 'A', to: 'B', count: 900 }, { from: 'A', to: 'C', count: 1 }, { from: 'C', to: 'D', count: 1 }, { from: 'B', to: 'C', count: 1 }]
  expect(mostLinked({ sheets, links, first: 'D' })).toBe('C')
  // Without links it is the first of the tour, and an empty book has none.
  expect(mostLinked({ sheets, links: [], first: 'D' })).toBe('D')
  expect(mostLinked({ sheets: [], links: [], first: undefined })).toBeUndefined()
})

const steps = (how: Breakdown['how'], ...lines: string[]): Breakdown => ({ how, lines: lines.map((l) => ({ sign: l[0] as Sign, label: l.slice(1), address: l, value: l.slice(1), area: { sheet: 'S', r1: 1, c1: 1, r2: 1, c2: 1 } }) as Line) })

test('the words above the lines say what was done with them', () => {
  const words: [Breakdown, string][] = [
    [steps('copy', '+1'), 'Copied from'],
    [steps('average', '+1', '+2'), 'The average of these 2'],
    [steps('average', '+1'), 'The average of this one number'],
    [steps('added', '+1'), 'Only this number is added up'],
    [steps('added', '+1', '+2', '+3'), 'These 3 added up'],
    [steps('steps', '-1'), 'This number with a minus in front'],
    [steps('added', '+Rent', '+Food'), 'Rent plus Food'],
    [steps('steps', '+Sales', '-Costs'), 'Sales minus Costs'],
    // One name for both, or a very long one, says less than the lines.
    [steps('steps', '+Rent', '-Rent'), 'The first minus the second'],
    [steps('steps', '+Rent', `-${'long '.repeat(12)}`), 'The first minus the second'],
    [{ how: 'steps', lines: [steps('steps', '*Rent').lines[0]!, { sign: '*', number: '12' }] }, 'Rent times 12'],
    [steps('steps', '+1', '-2', '-3'), 'The first minus the other 2'],
    [steps('steps', '+1', '-2', '+3'), 'Start with the first, then add or take away the others'],
    [steps('steps', '-1', '+2'), 'Start with the first, then add the second'],
    [steps('steps', '*Cups', '*Price'), 'Cups times Price'],
    [steps('steps', '*Profit', '/Sales'), 'Profit divided by Sales'],
    [steps('steps', '*1', '*2', '*3'), 'These 3 multiplied'],
    [steps('steps', '*1', '*2', '/3'), 'Multiplied and divided, in this order'],
  ]
  for (const [made, heading] of words) expect(headingOf(made)).toBe(heading)
})

test('a link that may be missing is blamed on the file, not on its formulas', () => {
  expect(UNSEEN).toBe('Something in this file picks its cells while it works, so a link may be missing here.')
})
