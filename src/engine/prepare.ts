// Rewrites what the engine cannot read into the same thing written in a way it can. Only the copy it calculates from is changed.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { dateNumber } from '../package/read'
import { withoutTables } from '../package/refs'
import type { RawBook } from '../types'

const STRICT = 'http://purl.oclc.org/ooxml/'
const MAX_UNPACKED = 500_000_000
const MAIN_PART = /(^|\/)workbook\.xml$/i
/** A whole column or row of another workbook, or very many rows of it. The engine needs all corners, and takes only so many cells. */
const LINKED = /("(?:[^"]|"")*")|((?:'\[\d+\](?:[^']|'')+'|\[\d+\][^\s!'"(),:;+*/^&=<>{}[\]-]+)!)(?:(\$?[A-Z]{1,3}):(\$?[A-Z]{1,3})|(\$?\d+):(\$?\d+)|(\$?[A-Z]{1,3}\$?\d{1,4}:\$?[A-Z]{1,3}\$?)\d{5,7})(?![\w.:(])/gi
/** A range that starts with a function and ends in a table, such as a running total. */
const ENDS_IN_TABLE = /\)\s*:\s*[^\s:()"[]+\[/
const FORMULA = /(<(?:\w+:)?f(?:\s[^>]*[^>/])?>)([^<]+)(?=<)/
const CELL = /<((?:\w+:)?)c(?:\s[^>]*[^>/])?>[\s\S]*?<\/\1c>/g
const NAMED = /(<(?:\w+:)?definedName\s[^>]*[^>/]>)([^<]*\[[^<]*)/g

/** Errors that Excel added later. The engine refuses a workbook that holds one. */
const NEW_ERROR = /(<(?:\w+:)?v>)#(?:FIELD!|CONNECT!|BLOCKED!|UNKNOWN!|BUSY!|EXTERNAL!|PYTHON!|TIMEOUT!)(?=<)/g

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (xml: string) =>
  xml.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all: string, hex?: string, dec?: string, name?: string) => (name ? (ENTITIES[name] ?? all) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))))
const encode = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** `last` is the last row that this file holds of any other workbook. */
const wholeLinks = (f: string, last: number) =>
  f.replace(LINKED, (all: string, text?: string, sheet?: string, c1?: string, c2?: string, r1?: string, r2?: string, area?: string) =>
    text ? all : c1 ? `${sheet}${c1}$1:${c2}$${last}` : r1 ? `${sheet}$A${r1}:$XFD${r2}` : `${sheet}${area}${last}`)

/** What the engine calculates from. The same bytes when nothing has to be rewritten. `refused`: the engine did not take that, so all is packed again. */
export function forEngine(bytes: Uint8Array, book: RawBook, refused = false, max = MAX_UNPACKED): Uint8Array {
  try {
    const main = Object.values(unzipSync(bytes, { filter: (f) => MAIN_PART.test(f.name) }))[0]
    const strict = !!main && strFromU8(main).includes(STRICT)
    const names = book.names.some((n) => n.ref.includes('['))
    const cells = book.sheets.some((s) => s.cells.some(({ formula: f }) => f?.includes('[') && (f.search(LINKED) >= 0 || ENDS_IN_TABLE.test(f))))
    if (!strict && !names && !cells && !refused) return bytes

    const sheets = new Map(book.sheets.map((s) => [s.path.replace(/^\//, '').toLowerCase(), s.name]))
    let size = 0
    const fits = (part: { originalSize: number }) => {
      if ((size += part.originalSize) > max) throw new Error('too large to rewrite')
      return true
    }
    const utf8 = new TextDecoder('utf-8', { fatal: true })
    const parts = Object.fromEntries(Object.entries(unzipSync(bytes, { filter: fits })).map(([name, part]) => [name.replaceAll('\\', '/').replace(/^\//, ''), part]))
    // At least 9,999, so that an area cut short here never ends above its start.
    let last = 9_999
    for (const [name, part] of Object.entries(parts))
      if (/externalLinks\/[^/]*\.xml$/i.test(name)) for (const [, row] of strFromU8(part).matchAll(/<(?:\w+:)?row\s[^>]*\br="(\d+)"/g)) last = Math.max(last, Number(row))

    const inCell = (cell: string, sheet: string) => {
      let now = cell
      if (cell.includes('['))
        now = now.replace(FORMULA, (all: string, tag: string, written: string) => {
          const f = decode(written)
          const row = /\sr="[A-Z]+(\d+)"/.exec(cell)?.[1]
          const linked = wholeLinks(f, last)
          const plain = row && ENDS_IN_TABLE.test(f) ? withoutTables(linked, sheet, book, Number(row)) : linked
          return plain === f ? all : tag + encode(plain)
        })
      // The engine does not read dates that are written out.
      if (strict && /^[^>]*\st="d"/.test(cell))
        now = now
          .replace(/<((?:\w+:)?)v>([^<]*)</, (all: string, prefix: string, raw: string) => {
            const number = dateNumber(raw, book.date1904)
            return Number.isFinite(number) ? `<${prefix}v>${number}<` : all
          })
          .replace(/\st="d"/, '')
      return now
    }

    for (const [name, part] of Object.entries(parts)) {
      const isMain = MAIN_PART.test(name)
      const sheet = sheets.get(name.toLowerCase())
      if (!(strict && /\.(xml|rels)$/i.test(name)) && !(isMain && names) && (sheet === undefined || !(cells || refused))) continue
      let xml = utf8.decode(part)
      if (strict)
        xml = xml
          .replaceAll(`${STRICT}officeDocument/`, 'http://schemas.openxmlformats.org/officeDocument/2006/')
          .replace(/http:\/\/purl\.oclc\.org\/ooxml\/(\w+)\//g, 'http://schemas.openxmlformats.org/$1/2006/')
      if (isMain) xml = xml.replace(NAMED, (_: string, tag: string, ref: string) => tag + encode(withoutTables(wholeLinks(decode(ref), last), '', book)))
      if (sheet !== undefined && (cells || strict)) xml = xml.replace(CELL, (cell: string) => inCell(cell, sheet))
      if (refused) xml = xml.replace(NEW_ERROR, '$1#VALUE!')
      parts[name] = strToU8(xml)
    }
    return zipSync(parts, { level: 0 })
  } catch {
    // Then the engine reads the file as it is, and what it cannot follow is marked as different.
    return bytes
  }
}
