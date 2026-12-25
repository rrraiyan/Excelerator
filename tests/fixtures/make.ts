// Builds synthetic .xlsx files in memory for tests.
import { strToU8, zipSync } from 'fflate'
import type { Value } from '../../src/types'

/** With `formula` (no leading "="), `value` is the stored result. `style` picks a format from a styles part given as an extra. */
export type FixtureCell = { value?: Value; formula?: string; style?: number }
/** `cells` is keyed by A1 address, and `cols` has the widths of the first columns. `xml` replaces the whole content of the worksheet element. */
export type FixtureSheet = { name: string; cols?: number[]; cells?: Record<string, FixtureCell>; xml?: string; state?: 'hidden' | 'veryHidden' }
/** Raw additions: `parts` are added or replaced whole, `rels` go into the workbook's relationships, `types` into the list of content types, `book` after its sheets. `store` skips compression. */
export type FixtureExtras = { parts?: Record<string, string | Uint8Array>; rels?: string; types?: string; bookPr?: string; book?: string; store?: boolean }

export const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006'
const SML = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
/** One relationship entry. `type` is the last part of its type address. */
export const rel = (id: string, type: string, target: string, mode = '') => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${mode && ` TargetMode="${mode}"`}/>`
export const rels = (list: string) => `<Relationships xmlns="${PKG}/relationships">${list}</Relationships>`
const part = (xml: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`)

function position(address: string) {
  const [, letters, row] = /^([A-Z]+)([1-9]\d*)$/.exec(address)!
  const col = [...letters!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)
  return { row: Number(row), col }
}

function cellXml(address: string, { value, formula, style }: FixtureCell) {
  const f = formula === undefined ? '' : `<f>${escape(formula)}</f>`
  let type = ''
  let body = ''
  if (typeof value === 'number') body = `<v>${value}</v>`
  else if (typeof value === 'boolean') [type, body] = ['b', `<v>${Number(value)}</v>`]
  else if (typeof value === 'string')
    [type, body] = formula === undefined ? ['inlineStr', `<is><t xml:space="preserve">${escape(value)}</t></is>`] : ['str', `<v>${escape(value)}</v>`]
  else if (value) [type, body] = ['e', `<v>${escape(value.error)}</v>`]
  return `<c r="${address}"${style ? ` s="${style}"` : ''}${type && ` t="${type}"`}>${f}${body}</c>`
}

function sheetXml({ cells = {}, cols = [], xml }: FixtureSheet) {
  if (xml !== undefined) return `<worksheet xmlns="${MAIN}" xmlns:r="${REL}">${xml}</worksheet>`
  const rows = new Map<number, [number, string][]>()
  for (const [address, cell] of Object.entries(cells)) {
    const { row, col } = position(address)
    if (!rows.has(row)) rows.set(row, [])
    rows.get(row)!.push([col, cellXml(address, cell)])
  }
  const data = [...rows]
    .sort(([a], [b]) => a - b)
    .map(([row, list]) => `<row r="${row}">${list.sort(([a], [b]) => a - b).map(([, xml]) => xml).join('')}</row>`)
  const widths = cols.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')
  return `<worksheet xmlns="${MAIN}">${widths && `<cols>${widths}</cols>`}<sheetData>${data.join('')}</sheetData></worksheet>`
}

export function makeXlsx(sheets: FixtureSheet[], { parts = {}, rels: bookRels = '', types = '', bookPr = '', book = '', store = false }: FixtureExtras = {}): Uint8Array<ArrayBuffer> {
  const ids = sheets.map((_, i) => i + 1)
  const override = (name: string, type: string) => `<Override PartName="${name}" ContentType="${SML}.${type}+xml"/>`
  const relationships = (list: string) => part(rels(list))
  return zipSync({
    '[Content_Types].xml': part(
      `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        override('/xl/workbook.xml', 'sheet.main') +
        ids.map((id) => override(`/xl/worksheets/sheet${id}.xml`, 'worksheet')).join('') +
        types +
        '</Types>',
    ),
    '_rels/.rels': relationships(`<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>`),
    'xl/workbook.xml': part(
      `<workbook xmlns="${MAIN}" xmlns:r="${REL}">${bookPr}<sheets>` +
        sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 1}"/>`).join('') +
        `</sheets>${book}</workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': relationships(ids.map((id) => `<Relationship Id="rId${id}" Type="${REL}/worksheet" Target="worksheets/sheet${id}.xml"/>`).join('') + bookRels),
    ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, part(sheetXml(s))])),
    ...Object.fromEntries(Object.entries(parts).map(([name, content]) => [name, typeof content === 'string' ? part(content) : content])),
    // One date for all, so that the same sheets always give the same bytes.
  }, { level: store ? 0 : 6, mtime: new Date(2027, 0, 1) })
}
