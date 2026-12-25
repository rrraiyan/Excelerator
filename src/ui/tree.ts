// The map of numbers: what a number is made of on one side and what it moves on the other, branch by branch.
import type { Area } from '../package/refs'
import type { Explained, Groups, Listed, Sign, Used } from '../types'
import { idOf, isSingle, type Step } from './views'

export type Side = 'made' | 'moves'
export type Item = Pick<Used, 'now' | 'unsure' | 'trust' | 'kind'> & {
  label: string
  value: string
  sign?: Sign
  /** The sheet and the address, or what else there is to say of it. */
  sheet?: string
  small?: string
  lit?: boolean
  /** Undefined for what cannot be opened, such as a number written in a formula. */
  step?: Step
  /** There is something behind it. */
  more?: boolean
}
/** What is behind a number on one side. `left` cells are not among them. */
export type Behind = { items: Item[]; left: number }

export type Node = {
  id: string
  parent: Node | undefined
  side: Side | undefined
  depth: number
  item: Item
  /** `none`: nothing is behind it. `again`: it stands further up already. `wait`: what is behind it is not read yet. */
  state: 'none' | 'shut' | 'open' | 'wait' | 'again'
  children: Node[]
  /** This box stands for that many others. */
  rest?: number
}

/** Boxes behind one number. More than this are one box, until it is opened. */
export const BRANCH = 8
/** Boxes that "Open all" stops at. */
export const MOST = 200

const isLit = ({ now, unsure }: Pick<Used, 'now' | 'unsure'>) => now !== undefined || !!unsure
/** A result was made from something, and so was a block of cells from its cells. */
const fromUsed = ({ label, address, area, value, now, unsure, trust, kind = trust && 'result' }: Used, step: Step = { area }): Item => ({
  label,
  value,
  ...(kind && { kind }),
  ...(now !== undefined && { now }),
  ...(unsure && { unsure }),
  ...(trust && { trust }),
  sheet: area.sheet,
  ...(!isSingle(area) && { small: address.split('!').at(-1)! }),
  lit: isLit({ ...(now !== undefined && { now }), ...(unsure && { unsure }) }),
  step,
  // What was not read may be worked out.
  more: kind === 'result' || kind === 'unread' || !isSingle(area),
})

/** The lines a number is made of, or the cells its formula names. */
export function madeOf({ steps, parts, filled }: Explained): Behind {
  const items = steps
    ? steps.lines.map((line, i): Item => {
        const sign = i || line.sign === '-' || line.sign === '/' ? { sign: line.sign } : {}
        return 'number' in line ? { label: line.number, value: '', small: 'Written in the formula', ...sign } : { ...fromUsed(line.source?.kind ? { ...line, kind: line.source.kind } : line, line.source ?? { area: line.area }), ...sign }
      })
    : filled
      ? [{ label: filled.table ? 'A what-if table' : 'The formula beside it', value: '', small: filled.address, sheet: filled.area.sheet, step: { area: filled.area }, more: true }]
      : parts.map((part) => fromUsed(part))
  return { items, left: 0 }
}
/** `more`: whether each of them goes on, where that is not told by the cell itself. */
export const cellsOf = ({ cells, total }: Listed, more?: boolean): Behind => ({ items: cells.map((c) => ({ ...fromUsed(c), ...(more !== undefined && { more }) })), left: total - cells.length })
export const movesOf = ({ cells, groups }: Groups): Behind => ({
  items: groups.map((g): Item => ({ ...fromUsed(g), ...(g.count > 1 && { small: `${g.count.toLocaleString('en')} cells` }), lit: g.moved > 0 || isLit(g), more: !!g.used })),
  left: cells - groups.reduce((n, g) => n + g.count, 0),
})

export const behindId = (side: Side, area: Area) => `${side} ${idOf(area)}`
export const nodeId = (side: Side, path: Area[]) => [side, ...path.map(idOf)].join(' > ')

/** What is open. With `all`, everything is but what is in `shut`, and with `whole` also those behind "more". */
export type Opened = { all: boolean; open: ReadonlySet<string>; shut: ReadonlySet<string>; whole?: boolean }

/**
 * The boxes that show, nearest first, and which of those behind them are still to be read. Everything stops at `MOST`
 * boxes, except where a person opened a branch.
 */
export function grow(root: Item, behind: ReadonlyMap<string, Behind>, { all, open, shut, whole: every }: Opened) {
  const missing: { side: Side; area: Area }[] = []
  /** All that is open, read or not. */
  const asked: typeof missing = []
  const top: Node = { id: 'root', parent: undefined, side: undefined, depth: 0, item: root, state: 'open', children: [] }
  const nodes = [top]
  const states: Record<Side, Node['state']> = { made: 'none', moves: 'none' }
  let stopped = false

  function fill(node: Node, side: Side): Node['state'] {
    const { area } = node.item.step!
    const id = node === top ? side : node.id
    if (shut.has(id) || !(all || open.has(id))) return 'shut'
    // Each of these would read a part of a big file, so a person opens them.
    if (node.item.kind === 'unread' && !open.has(id)) return 'shut'
    if (!open.has(id) && nodes.length >= MOST) {
      stopped = true
      return 'shut'
    }
    asked.push({ side, area })
    const found = behind.get(behindId(side, area))
    if (!found) {
      missing.push({ side, area })
      return 'wait'
    }
    if (!found.items.length) return 'none'
    const prefix = node === top ? side : node.id
    const room = every ? Math.max(BRANCH, MOST - nodes.length) : BRANCH
    const whole = open.has(`${prefix} > rest`) || found.items.length <= room + 1
    if (every && !whole) stopped = true
    const seen = new Map<string, number>()
    for (const [i, item] of (whole ? found.items : found.items.slice(0, room)).entries()) {
      const own = item.step ? idOf(item.step.area) : `written ${i}`
      // The same cell can stand twice in one formula.
      const times = (seen.get(own) ?? 0) + 1
      seen.set(own, times)
      node.children.push({ id: `${prefix} > ${own}${times > 1 ? ` (${times})` : ''}`, parent: node, side, depth: node.depth + 1, item, state: 'none', children: [] })
    }
    const rest = found.left + (whole ? 0 : found.items.length - room)
    if (rest) node.children.push({ id: `${prefix} > rest`, parent: node, side, depth: node.depth + 1, item: { label: `${rest.toLocaleString('en')} more`, value: '' }, state: whole ? 'none' : 'shut', children: [], rest })
    return 'open'
  }

  for (const side of ['made', 'moves'] as const) if (root.step) states[side] = fill(top, side)
  nodes.push(...top.children)
  // One level after the other, so that a limit cuts the far ones.
  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i]!
    if (node.rest || !node.item.more || !node.item.step) continue
    const own = idOf(node.item.step.area)
    let above = node.parent
    while (above && !(above.item.step && idOf(above.item.step.area) === own)) above = above.parent
    node.state = above ? 'again' : fill(node, node.side!)
    nodes.push(...node.children)
  }
  return { top, nodes, states, missing, asked, stopped }
}
export type Grown = ReturnType<typeof grow>

export const BOX = { w: 216, h: 80, gapX: 48, gapY: 14 }
export type Place = { x: number; y: number }

/** Where each box stands: what a number is made of to its right and what it moves to its left, each beside the middle of what is behind it. Where that is far apart, it stands near the first of them, so that something is always in view next to it. */
export function layOut({ top, nodes }: Pick<Grown, 'top' | 'nodes'>): Map<string, Place> {
  const places = new Map<string, Place>()
  const middle: number[] = []
  for (const side of ['made', 'moves'] as const) {
    let row = 0
    const put = (node: Node): number => {
      const children = node === top ? node.children.filter((c) => c.side === side) : node.children
      const ys = children.map(put)
      const line = BOX.h + BOX.gapY
      const half = ys.length ? (ys.at(-1)! - ys[0]!) / 2 : 0
      const y = ys.length ? ys[0]! + (half > 4 * line ? 1.5 * line : half) : row++ * line
      if (node !== top) places.set(node.id, { x: (side === 'made' ? 1 : -1) * node.depth * (BOX.w + BOX.gapX), y })
      return y
    }
    middle.push(put(top))
  }
  // Both sides are moved so that the number in the middle is on one line.
  for (const node of nodes) if (node !== top) places.get(node.id)!.y -= middle[node.side === 'made' ? 0 : 1]!
  places.set(top.id, { x: 0, y: 0 })
  return places
}
