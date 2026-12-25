// The number on the first page that can be followed back, without opening a file. It is what the app says about
// public/cafe.xlsx: tests/fixtures/example.write.ts writes both, and a test holds them equal.
import { type Area, parseArea } from '../package/refs'
import type { Explained, Line, Sign } from '../types'
import type { Answer } from './answers'
import kept from './example.json'
import { idOf, refOf, type Step } from './views'

/** A cell as its sheet's place in the list and its address, such as "0!B4". */
type Id = string
/** `lines` are the sign and the cell, or the number written in the formula, then the size beside the largest line, and the cell that a copy leads to. */
export type Example = { sheets: string[]; start: Id; cells: Record<Id, { name: string; value: string; how?: string; rounded?: true; lines?: (string | number | null)[][] }> }
const { sheets, start, cells } = kept as Example

function areaOf(id: Id): Area {
  const [sheet, address] = id.split('!') as [string, string]
  return parseArea(sheets[Number(sheet)]!, address)!
}

function lineOf([sign, of, share, source]: (string | number | null)[]): Line {
  if (typeof of === 'number') return { sign: sign as Sign, number: String(of) }
  const area = areaOf(of!)
  const { name, value } = cells[of!]!
  return { sign: sign as Sign, label: name, address: of!.split('!')[1]!, area, value, ...(share !== null && { share: share as number }), ...(source && { source: { area: areaOf(source as string), via: [refOf(area)] } }) }
}

export const demoStart: Step = { area: areaOf(start) }
export const demoAnswers = new Map<string, Answer>(
  Object.entries(cells).map(([id, { name, value, how, rounded, lines }]) => {
    const cell: Explained = { name, value, from: 'nearby', kind: lines ? 'result' : 'typed', number: true, sentence: null, parts: [], ...(lines && { steps: { how, lines: lines.map(lineOf), ...(rounded && { rounded }) } as Explained['steps'] }) }
    return [idOf(areaOf(id)), { cell }]
  }),
)
