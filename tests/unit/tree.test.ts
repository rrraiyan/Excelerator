import { expect, test } from 'vitest'
import type { Area } from '../../src/package/refs'
import { type Behind, behindId, BOX, BRANCH, grow, type Item, layOut, madeOf, MOST, movesOf, type Side } from '../../src/ui/tree'
import type { Explained, Groups } from '../../src/types'

const area = (row: number, r2 = row): Area => ({ sheet: 'S', r1: row, c1: 1, r2, c2: 1 })
const item = (row: number, more = true): Item => ({ label: `N${row}`, value: String(row), step: { area: area(row) }, more })
const known = (...all: [Side, number, Behind][]) => new Map(all.map(([side, row, behind]) => [behindId(side, area(row)), behind]))
const items = (...rows: number[]): Behind => ({ items: rows.map((r) => item(r)), left: 0 })
const opened = (all: boolean, open: string[] = [], shut: string[] = []) => ({ all, open: new Set(open), shut: new Set(shut) })
const labels = (nodes: { item: Item }[]) => nodes.map((n) => n.item.label)

test('only what was opened shows, and what is not read yet is asked for', () => {
  const behind = known(['made', 1, items(2, 3)])
  const first = grow(item(1), behind, opened(false, ['made', 'moves']))
  expect(labels(first.nodes)).toEqual(['N1', 'N2', 'N3'])
  expect(first.states).toEqual({ made: 'open', moves: 'wait' })
  expect(first.missing).toEqual([{ side: 'moves', area: area(1) }])
  expect(first.nodes[1]!.state).toBe('shut')
  const next = grow(item(1), behind, opened(false, ['made', first.nodes[1]!.id]))
  expect(next.nodes[1]!.state).toBe('wait')
  expect(next.missing).toEqual([{ side: 'made', area: area(2) }])
  expect(labels(grow(item(1), behind, opened(true, [], ['made', 'moves'])).nodes)).toEqual(['N1'])
})

test('a circle ends where a number stands again', () => {
  const { nodes, missing } = grow(item(1), known(['made', 1, items(2)], ['made', 2, items(1)], ['moves', 1, items()]), opened(true))
  expect(nodes.map((n) => n.state)).toEqual(['open', 'open', 'again'])
  expect(missing).toEqual([])
})

test('many are one box until it is opened, and those that were not read are counted', () => {
  const rows = Array.from({ length: BRANCH + 4 }, (_, i) => i + 2)
  const behind = known(['made', 1, { ...items(...rows), left: 5 }])
  const shut = grow(item(1), behind, opened(false, ['made']))
  expect(shut.nodes).toHaveLength(BRANCH + 2)
  expect(shut.nodes.at(-1)).toMatchObject({ rest: 9, state: 'shut', item: { label: '9 more' } })
  const open = grow(item(1), behind, opened(false, ['made', shut.nodes.at(-1)!.id]))
  expect(open.nodes).toHaveLength(rows.length + 2)
  expect(open.nodes.at(-1)).toMatchObject({ rest: 5, state: 'none' })
})

test('with whole, those behind "more" show too, up to the limit', () => {
  const many = (n: number) => known(['made', 1, items(...Array.from({ length: n }, (_, i) => i + 2))], ['moves', 1, items()])
  const some = grow(item(1), many(15), { ...opened(true), whole: true })
  expect(some.nodes.filter((n) => n.rest)).toEqual([])
  expect(some.nodes).toHaveLength(16)
  const lots = grow(item(1), many(MOST + 50), { ...opened(true), whole: true })
  expect(lots.stopped).toBe(true)
  expect(lots.nodes.at(-1)!.rest).toBeGreaterThan(50)
})

test('what was not read may go on, and is read only when a person opens it', () => {
  const part = { label: 'B9000', address: 'B9000', area: area(9), value: 'open it to see its value', kind: 'unread' as const }
  const behind = known(['made', 1, madeOf({ parts: [part, { ...part, area: area(8), kind: 'typed' as const }] } as unknown as Explained)], ['moves', 1, items()])
  const { nodes, missing } = grow(item(1), behind, opened(true))
  expect(nodes.map((n) => [n.item.kind, n.state])).toEqual([[undefined, 'open'], ['unread', 'shut'], ['typed', 'none']])
  expect(missing).toEqual([])
  expect(grow(item(1), behind, opened(true, [nodes[1]!.id])).missing).toEqual([{ side: 'made', area: area(9) }])
})

test('open all stops at its limit, and says so', () => {
  const all = new Map<string, Behind>()
  let next = 2
  for (let i = 1; i < 400; i++) all.set(behindId('made', area(i)), items(next++, next++, next++))
  all.set(behindId('moves', area(1)), items())
  const { nodes, stopped } = grow(item(1), all, opened(true))
  expect(stopped).toBe(true)
  expect(nodes.length).toBeGreaterThanOrEqual(MOST)
  expect(nodes.length).toBeLessThan(MOST + 3)
})

test('one cell named twice makes two boxes with their own ids', () => {
  const { nodes } = grow(item(1), known(['made', 1, items(2, 2)]), opened(false, ['made']))
  expect(new Set(nodes.map((n) => n.id)).size).toBe(3)
})

test('no two boxes overlap, and the number stands in the middle of both sides', () => {
  const behind = known(['made', 1, items(2, 3, 4)], ['made', 2, items(5, 6)], ['made', 4, items(7, 8, 9)], ['moves', 1, items(10, 11)], ['moves', 10, items(12)])
  for (const row of [3, 5, 6, 7, 8, 9]) behind.set(behindId('made', area(row)), items())
  for (const row of [11, 12]) behind.set(behindId('moves', area(row)), items())
  const grown = grow(item(1), behind, opened(true))
  const places = [...layOut(grown)]
  expect(places).toHaveLength(12)
  expect(places.find(([id]) => id === 'root')![1]).toEqual({ x: 0, y: 0 })
  for (const [a, p] of places) for (const [b, q] of places) if (a !== b) expect(Math.abs(p.x - q.x) >= BOX.w || Math.abs(p.y - q.y) >= BOX.h, `${a} and ${b}`).toBe(true)
  expect(places.filter(([, p]) => p.x < 0)).toHaveLength(3)
})

test('lines keep their signs, a written number has nothing behind it, and a group says how many cells it has', () => {
  const used = (row: number, trust?: 'matched') => ({ label: `L${row}`, address: `A${row}`, area: area(row), value: '1', ...(trust && { trust }) })
  const cell = { steps: { how: 'steps', lines: [{ sign: '+', ...used(2, 'matched') }, { sign: '-', number: '5' }, { sign: '-', ...used(3) }] }, parts: [] } as unknown as Explained
  expect(madeOf(cell).items.map(({ label, sign, more }) => [label, sign, more])).toEqual([['L2', undefined, true], ['5', '-', undefined], ['L3', '-', false]])
  const groups = { cells: 20, groups: [{ ...used(4), area: area(4, 15), address: 'A4:A15', sheet: 'S', count: 12, moved: 0, used: true }] } as Groups
  expect(movesOf(groups)).toMatchObject({ left: 8, items: [{ small: '12 cells', more: true }] })
})
