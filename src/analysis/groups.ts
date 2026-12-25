// Many cells told as few: those in one line that are worked out the same way.
import type { Area } from '../package/refs'
import type { CellRef } from '../types'

type Way = 'row' | 'col'

/** Runs of cells next to each other along `way`, which `same` gives the same text. */
function runs(cells: CellRef[], way: Way, same: (r: CellRef) => string): Area[] {
  const across: Way = way === 'row' ? 'col' : 'row'
  const sorted = [...cells].sort((a, b) => a[across] - b[across] || a[way] - b[way])
  const found: Area[] = []
  let last: CellRef | undefined
  let text = ''
  for (const cell of sorted) {
    const own = same(cell)
    const { sheet, row, col } = cell
    if (last && last[across] === cell[across] && last[way] + 1 === cell[way] && own === text) Object.assign(found.at(-1)!, { r2: row, c2: col })
    else found.push({ sheet, r1: row, c1: col, r2: row, c2: col })
    last = cell
    text = own
  }
  return found.sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1)
}

/** The cells of each sheet along its rows or down its columns, whichever makes fewer groups. The sheets keep their order. */
export function grouped(cells: CellRef[], same: (r: CellRef) => string): Area[] {
  const sheets = new Map<string, CellRef[]>()
  for (const cell of cells) {
    const list = sheets.get(cell.sheet)
    if (list) list.push(cell)
    else sheets.set(cell.sheet, [cell])
  }
  return [...sheets.values()].flatMap((list) => {
    const [rows, columns] = [runs(list, 'col', same), runs(list, 'row', same)]
    return columns.length < rows.length ? columns : rows
  })
}
