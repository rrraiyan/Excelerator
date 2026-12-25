import { expect, test } from 'vitest'
import { lanesOf } from '../../src/ui/lanes'
import type { Overview } from '../../src/types'

const make = (kinds: Record<string, string>, links: [string, string][]) => ({ sheets: Object.entries(kinds).map(([name, kind]) => ({ name, kind })), links: links.map(([from, to]) => ({ from, to, count: 1 })) }) as unknown as Overview
const lanes = (o: Overview) => lanesOf(o).map((l) => [l.kind, l.sheets.map((s) => s.name).join()])

test('sheets that work things out stand right of what they use', () => {
  const o = make({ End: 'result', Late: 'working', Early: 'working', Side: 'working', In: 'input', Note: 'alone' }, [['In', 'Early'], ['Early', 'Late'], ['In', 'Side'], ['Late', 'End']])
  expect(lanes(o)).toEqual([['input', 'In'], ['working', 'Early,Side'], ['working', 'Late'], ['result', 'End'], ['alone', 'Note']])
})

test('sheets that use each other in a circle, or themselves, still get a place each', () => {
  const o = make({ A: 'working', B: 'working', C: 'working' }, [['A', 'B'], ['B', 'C'], ['C', 'A'], ['A', 'A']])
  expect(lanesOf(o).flatMap((l) => l.sheets.map((s) => s.name)).sort()).toEqual(['A', 'B', 'C'])
})
