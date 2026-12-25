// Compares dump.ts with excel.ps1 for every workbook in a folder. Prints ids and counts only; --cells adds addresses.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sameValue } from '../../src/engine/trust'
import type { Trust, Value } from '../../src/types'

const ERRORS: Record<number, string> = { [-2146826288]: '#NULL!', [-2146826281]: '#DIV/0!', [-2146826273]: '#VALUE!', [-2146826265]: '#REF!', [-2146826259]: '#NAME?', [-2146826252]: '#NUM!', [-2146826246]: '#N/A', [-2146826245]: '#GETTING_DATA', [-2146826243]: '#SPILL!', [-2146826238]: '#CALC!' }
type Ours = { level: string; results: [string, number, number][]; trust: Trust[]; base: Value[]; changes: { ref: object; values: Value[]; affected: number[]; complete: boolean }[] }
type Step = [string, [number, number, number | string | boolean | { error: number }][]][] | null

const [folder, detail] = process.argv.slice(2)
const total: Record<string, number> = {}
for (const name of readdirSync(folder!).filter((n) => n.endsWith('.ours.json')).sort()) {
  const id = name.replace('.ours.json', '')
  const path = join(folder!, `${id}.excel.json`)
  if (!existsSync(path)) {
    console.log(id, 'NO EXCEL RESULT')
    continue
  }
  const ours = JSON.parse(readFileSync(join(folder!, name), 'utf8')) as Ours
  const steps = (JSON.parse(readFileSync(path, 'utf8')) as Step[]).map((step) => {
    if (!step) return undefined
    const cells = new Map(step.flatMap(([sheet, list]) => list.map(([r, c, v]) => [JSON.stringify([sheet, r, c]), typeof v === 'object' ? { error: ERRORS[v.error] ?? String(v.error) } : v] as [string, Value])))
    return ours.results.map((r) => cells.get(JSON.stringify(r)) ?? null)
  })
  const excel = steps[0]!
  const counts: Record<string, number> = {}
  const cells: string[] = []
  const count = (what: string, i?: number, more = '') => {
    counts[what] = (counts[what] ?? 0) + 1
    if (detail && i !== undefined) cells.push(`${what} ${ours.results[i]![1]},${ours.results[i]![2]}@${ours.results[i]![0].length}${more}`)
  }
  ours.results.forEach((_, i) => {
    const state = ours.trust[i]!
    const same = sameValue(ours.base[i]!, excel[i]!)
    count(`${state}-${same ? 'same' : 'DIFFERENT'}`, same ? undefined : i)
  })
  ours.changes.forEach((change, n) => {
    const after = steps[n + 1]
    if (!after) return count('change-skipped-protected')
    count('changes')
    ours.results.forEach((_, i) => {
      if (ours.trust[i] === 'random') return
      const moved = !sameValue(after[i]!, excel[i]!)
      if (moved) count('moved')
      if (moved && !change.affected[i] && change.complete) count('MISSED', i, ` change ${n}`)
      if (ours.trust[i] === 'matched' && !sameValue(change.values[i]!, after[i]!)) count('changed-DIFFERENT', i, ` change ${n}`)
      else if (moved && ours.trust[i] === 'matched') count('changed-same')
    })
  })
  for (const [k, v] of Object.entries(counts)) total[k] = (total[k] ?? 0) + v
  console.log(id, ours.level, Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' '), cells.slice(0, 12).join(' | '))
}
console.log('TOTAL', total)
