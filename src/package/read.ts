// Turns an .xlsx file into a RawBook, or a plain reason why it cannot be opened.
import { CHANGED, type ColumnSummary, type RawBook, type RawCell, type RawSheet, type Refusal, type Value } from '../types'
import { type Area, columnLetters, columnNumber, listRefs, MAX_FORMULA, parseArea, picksCells, shiftFormula, toPattern } from './refs'
import { bytesOf, LIMITS, openZip, type Part, partKey, Refused, type Zip } from './zip'
import { type Handlers, readXml, relationId } from './xml'

const MAX_CELLS = 2_000_000
/** The engine cannot open a workbook with a larger part. */
const MAX_PART = 128 * 1024 * 1024
const BIG_ROWS = 50
const HEADER_ROWS = 20
const MAX_GROUPS = 500
const MAX_DISTINCT = 200
const COMMON = 5
/** Characters of formula text to keep. A small file can ask for far more by sharing one long formula. */
const MAX_FORMULA_TEXT = 256e6

const REFUSALS: Record<Refusal['code'], Omit<Refusal, 'code'>> = {
  password: { message: 'This workbook is locked with a password.', next: 'Open it in Excel, go to File, Info, Protect Workbook, Encrypt with Password, clear the password and save a copy. Then open the copy here.' },
  'old-format': { message: 'This workbook is in an older or binary Excel format (.xls or .xlsb).', next: 'Open it in Excel, choose Save As, pick "Excel Workbook (.xlsx)" and open the new file here.' },
  damaged: { message: 'This file is damaged or incomplete, so its numbers could not be trusted.', next: 'If you downloaded it or got it by email, get a fresh copy. If Excel can still open it, save it as a new .xlsx file and open that one here.' },
  'not-excel': { message: 'This is not an Excel workbook.', next: 'Choose a file that ends in .xlsx or .xlsm.' },
  'too-big': { message: 'This workbook is larger than Excelerator can open: over 500 MB, or over 4 GB once unpacked.', next: 'Split it into smaller workbooks in Excel and open them one at a time.' },
}

/** Excel's built-in formats that change how a value looks. The currency sign in 5 to 8, 42 and 44 depends on the PC that wrote the file, so it is left out. */
const BUILT_IN: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '#,##0 ;(#,##0)', 6: '#,##0 ;[Red](#,##0)', 7: '#,##0.00 ;(#,##0.00)', 8: '#,##0.00 ;[Red](#,##0.00)', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
  14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm',
  37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 41: '#,##0 ;(#,##0);"-"', 42: '#,##0 ;(#,##0);"-"', 43: '#,##0.00 ;(#,##0.00);"-"', 44: '#,##0.00 ;(#,##0.00);"-"',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
}

/** Excel writes control characters as _x000A_. */
const unescape = (s: string) => (s.includes('_x') ? s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))) : s)
const ERRORS = new Set(['#DIV/0!', '#N/A', '#NAME?', '#NULL!', '#NUM!', '#REF!', '#VALUE!', '#SPILL!', '#CALC!', '#GETTING_DATA'])
const isTrue = (s: string | undefined) => s === '1' || s?.toLowerCase() === 'true'
const quoted = (a: Area) => `'${a.sheet.replaceAll("'", "''")}'!$${columnLetters(a.c1)}$${a.r1}:$${columnLetters(a.c2)}$${a.r2}`

// Opening the package

async function checkSignature(file: Blob, signal?: AbortSignal) {
  if (file.size > LIMITS.file) throw new Refused('too-big')
  const head = await bytesOf(file, 0, 8)
  if (head[0] === 0x50 && head[1] === 0x4b) return
  if (![0xd0, 0xcf, 0x11, 0xe0].every((b, i) => head[i] === b)) throw new Refused('not-excel')
  // Both locked .xlsx and old .xls files use this container. Only the locked one names an EncryptedPackage.
  const marker = [...'EncryptedPackage'].flatMap((c) => [c.charCodeAt(0), 0])
  const piece = 1 << 20
  for (let from = 0; from < file.size; from += piece) {
    signal?.throwIfAborted()
    const bytes = await bytesOf(file, from, from + piece + marker.length)
    for (let i = bytes.indexOf(marker[0]!); i >= 0; i = bytes.indexOf(marker[0]!, i + 1)) if (marker.every((b, n) => bytes[i + n] === b)) throw new Refused('password')
  }
  throw new Refused('old-format')
}

type Relation = { id: string; type: string; target: string; external: boolean }
type Styles = (string | undefined)[]
type Package = { file: Blob; zip: Zip; relations: Relation[]; styles: Styles; date1904: boolean; textErrors: boolean }

const relationsPath = (path: string) => path.replace(/([^/]*)$/, '_rels/$1.rels')

function resolve(from: string, target: string) {
  const steps = target.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const step of target.split('/')) {
    if (step === '..') steps.pop()
    else if (step && step !== '.') steps.push(step)
  }
  return steps.join('/')
}

function decode(target: string) {
  try {
    return decodeURIComponent(target)
  } catch {
    return target
  }
}

async function readRelations(file: Blob, zip: Zip, path: string, signal?: AbortSignal): Promise<Relation[]> {
  const part = zip.parts.get(partKey(relationsPath(path)))
  const list: Relation[] = []
  if (part)
    await readXml(file, part, {
      open(name, a) {
        if (name !== 'Relationship') return
        const external = a.TargetMode === 'External'
        list.push({ id: a.Id ?? '', type: (a.Type ?? '').split('/').at(-1)!, target: external ? decode(a.Target ?? '') : resolve(path, decode(a.Target ?? '')), external })
      },
    }, undefined, signal)
  return list
}

function needPart(zip: Zip, path: string | undefined): Part {
  const part = path === undefined ? undefined : zip.parts.get(partKey(path))
  if (!part) throw new Refused('damaged', 'missing part')
  return part
}

async function readStyles(file: Blob, part: Part | undefined, signal?: AbortSignal): Promise<Styles> {
  const custom = new Map<number, string>()
  const styles: Styles = []
  let inCells = false
  if (part)
    await readXml(file, part, {
      open(name, a) {
        if (name === 'numFmt') custom.set(Number(a.numFmtId), a.formatCode ?? '')
        else if (name === 'cellXfs') inCells = true
        else if (name === 'xf' && inCells) {
          const id = Number(a.numFmtId ?? 0)
          const format = custom.get(id) ?? BUILT_IN[id]
          styles.push(format === 'General' ? undefined : format)
        }
      },
      close(name) {
        if (name === 'cellXfs') inCells = false
      },
      plain: true,
    }, undefined, signal)
  return styles
}

type SheetEntry = { name: string; hidden: boolean; path: string; type: string }

async function openPackage(file: Blob, signal?: AbortSignal) {
  await checkSignature(file, signal)
  const zip = await openZip(file)
  if (!zip.parts.has('[content_types].xml')) throw new Refused('not-excel')
  const root = (await readRelations(file, zip, '', signal)).find((r) => r.type === 'officeDocument')?.target ?? 'xl/workbook.xml'
  if (root.toLowerCase().endsWith('.bin')) throw new Refused('old-format')
  const relations = await readRelations(file, zip, root, signal)

  const sheets: SheetEntry[] = []
  const names: { name: string; scope?: number; ref: string }[] = []
  const links: string[] = []
  let date1904 = false
  let asShown = false
  let first = true
  let current: (typeof names)[number] | undefined
  const find = (id: string | undefined) => relations.find((r) => r.id === id)
  await readXml(file, needPart(zip, root), {
    open(name, a) {
      if (first && name !== 'workbook') throw new Refused('not-excel')
      first = false
      if (name === 'workbookPr') date1904 = isTrue(a.date1904)
      else if (name === 'calcPr') asShown = a.fullPrecision !== undefined && !isTrue(a.fullPrecision)
      else if (name === 'sheet') {
        const relation = find(relationId(a))
        if (!relation) throw new Refused('damaged', 'sheet without a part')
        sheets.push({ name: unescape(a.name ?? ''), hidden: a.state === 'hidden' || a.state === 'veryHidden', path: relation.target, type: relation.type })
      } else if (name === 'externalReference') {
        const target = find(relationId(a))?.target
        if (target) links.push(target)
      } else if (name === 'definedName') current = { name: a.name ?? '', ref: '', ...(a.localSheetId !== undefined && { scope: Number(a.localSheetId) }) }
    },
    text(t) {
      if (current) current.ref += t
    },
    close(name) {
      if (name !== 'definedName' || !current) return
      if (current.ref.length > MAX_FORMULA) throw new Refused('damaged', 'name length')
      // Print areas, filters and the like are Excel's own notes, not names a person uses.
      if (!current.name.startsWith('_xlnm.')) names.push(current)
      current = undefined
    },
    plain: true,
  }, undefined, signal)
  // Sheets are told apart by name, and each has a part of its own.
  for (const list of [sheets.map((s) => s.name.toLowerCase()), sheets.map((s) => partKey(s.path))]) if (new Set(list).size < list.length) throw new Refused('damaged', 'two sheets in one')
  const styles = await readStyles(file, partOf(zip, relations, 'styles'), signal)
  return { pack: { file, zip, relations, styles, date1904, textErrors: !zip.parts.has('docprops/app.xml') } satisfies Package, sheets, names, links, asShown }
}

function partOf(zip: Zip, relations: Relation[], type: string) {
  const target = relations.find((r) => r.type === type && !r.external)?.target
  return target === undefined ? undefined : zip.parts.get(partKey(target))
}

/** Reads the shared texts that are asked for, and stops once it has them. */
async function readTexts(pack: Package, wanted: Set<number>, whole: boolean, onRead?: (packed: number) => void, signal?: AbortSignal): Promise<Map<number, string>> {
  const texts = new Map<number, string>()
  if (!wanted.size) return texts
  let index = -1
  let text = ''
  let inText = false
  let skip = 0
  await readXml(pack.file, needPart(pack.zip, pack.relations.find((r) => r.type === 'sharedStrings')?.target), {
    open(name) {
      if (name === 'si') {
        if (texts.size === wanted.size) return false
        index++
        text = ''
      } else if (name === 'rPh') skip++
      else if (name === 't') inText = !skip
    },
    text(t) {
      if (inText && wanted.has(index)) text += t
    },
    close(name) {
      if (name === 't') inText = false
      else if (name === 'rPh') skip--
      else if (name === 'si' && wanted.has(index)) texts.set(index, unescape(text))
    },
    whole,
  }, onRead, signal)
  if (texts.size !== wanted.size) throw new Refused('damaged', 'missing shared text')
  return texts
}

// Reading a sheet

const EPOCH_1900 = Date.UTC(1899, 11, 30)
const EPOCH_1904 = Date.UTC(1904, 0, 1)

/** Excel's number for a date, a time or a length of time that is written out, as in a workbook saved as Strict. NaN for anything else. */
export function dateNumber(raw: string, date1904: boolean): number {
  const start = date1904 ? EPOCH_1904 : EPOCH_1900
  const time = /^T?(\d+):(\d+)(?::([\d.]+))?Z?$/.exec(raw)
  const length = /^PT(?=\d)(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?$/.exec(raw)
  if (time || length) {
    const [hours, minutes, seconds] = (time ?? length)!.slice(1, 4).map((n) => Number(n ?? 0)) as [number, number, number]
    // A length counts from 1900 in every workbook.
    return (hours * 3600 + minutes * 60 + seconds) / 86_400 - (length ? (start - EPOCH_1900) / 86_400_000 : 0)
  }
  return (Date.parse(/T.*(Z|[+-]\d\d:?\d\d)$/.test(raw) || !raw.includes('T') ? raw : raw + 'Z') - start) / 86_400_000
}

function toValue(type: string | undefined, raw: string, date1904: boolean): Value {
  if (type === 'b') return isTrue(raw)
  if (type === 'e') return { error: raw }
  if (type === 'str' || type === 'inlineStr') return unescape(raw)
  const number = type === 'd' ? dateNumber(raw, date1904) : Number(raw)
  if (!Number.isFinite(number)) throw new Refused('damaged', 'number')
  return number
}

/** `text` is an index into the shared texts. The formula is worked out on demand, because spreading millions of shared ones is slow. */
type Found = { cell: RawCell; text?: number; formula?: { get: () => string; pattern: () => string; shared?: Shared } }
type Shared = { formula: string; row: number; col: number; pattern: string }
type SheetHandlers = {
  /** Called for every filled cell, in order. Return false to stop. */
  cell: (found: Found) => boolean | void
  open?: Handlers['open']
  text?: Handlers['text']
  close?: Handlers['close']
}

function sheetParser(pack: Package, on: SheetHandlers): Handlers {
  let row = 0
  let col = 0
  let type: string | undefined
  let style = 0
  let raw: string | undefined
  let formula: string | undefined
  let formulaAttributes: Record<string, string> | undefined
  let into: 'v' | 'f' | 't' | undefined
  let phonetic = 0
  let inCell = false
  let stop = false
  const shared = new Map<string, Shared>()
  let blocks: { area: Area; ref: string }[] = []

  function finish(): Found | undefined {
    if (formula && formula.length > MAX_FORMULA) throw new Refused('damaged', 'formula length')
    const cell: RawCell = { row, col, value: undefined }
    let text: number | undefined
    let master: Shared | undefined
    if (raw !== undefined && (raw !== '' || type === 'str' || type === 'inlineStr')) {
      if (type === 's') {
        text = Number(raw)
        if (!Number.isInteger(text)) throw new Refused('damaged', 'shared text index')
      } else cell.value = toValue(type, raw, pack.date1904)
    }
    if (formulaAttributes) {
      const { t, si = '', ref } = formulaAttributes
      if (t === 'shared') {
        if (!formula) {
          master = shared.get(si)
          if (!master) throw new Refused('damaged', 'shared formula')
        } else if (ref || !shared.has(si)) shared.set(si, { formula, row, col, pattern: toPattern(formula, row, col) })
      } else if ((t === 'array' || t === 'dataTable') && ref) {
        const area = parseArea('', ref)
        if (!area) throw new Refused('damaged', 'array range')
        blocks.push({ area, ref })
      }
    }
    // Google Sheets and others store a formula's error as text, and leave out the part that names the program.
    if (pack.textErrors && type === 'str' && formulaAttributes && raw && ERRORS.has(raw) && !(formula || master?.formula)?.includes(`"${raw}"`)) cell.value = { error: raw }
    if (blocks.length) {
      blocks = blocks.filter((b) => b.area.r2 >= row)
      const block = blocks.find(({ area: a }) => row >= a.r1 && col >= a.c1 && col <= a.c2)
      if (block) cell.arrayRef = block.ref
    }
    if (cell.value === undefined && text === undefined && !formula && !master) return undefined
    const numFmt = pack.styles[style]
    if (numFmt !== undefined) cell.numFmt = numFmt
    const found: Found = { cell }
    if (text !== undefined) found.text = text
    if (master) {
      const { formula: source, row: fromRow, col: fromCol, pattern } = master
      found.formula = { get: () => shiftFormula(source, row - fromRow, col - fromCol), pattern: () => pattern, shared: master }
    } else if (formula) {
      const own = formula
      found.formula = { get: () => own, pattern: () => toPattern(own, row, col) }
    }
    return found
  }

  return {
    open(name, a) {
      if (stop) return false
      if (inCell) {
        if (name === 'v') [into, raw] = ['v', '']
        else if (name === 'f') [into, formula, formulaAttributes] = ['f', '', a]
        else if (name === 'rPh') phonetic++
        else if (name === 't' && !phonetic) {
          into = 't'
          raw ??= ''
        }
        return
      }
      if (name === 'row') {
        row = a.r ? Number(a.r) : row + 1
        col = 0
      } else if (name === 'c') {
        if (a.r) {
          const digits = a.r.search(/\d/)
          col = columnNumber(a.r.slice(0, digits))
          row = Number(a.r.slice(digits))
        } else col++
        if (!(row >= 1 && row <= 1048576 && col >= 1 && col <= 16384)) throw new Refused('damaged', 'cell address')
        inCell = true
        type = a.t
        style = a.s ? Number(a.s) : 0
        raw = formula = formulaAttributes = undefined
      } else return on.open?.(name, a)
    },
    text(t) {
      if (into === 'f') formula += t
      else if (into) raw += t
      else on.text?.(t)
    },
    close(name) {
      if (!inCell) return on.close?.(name)
      if (name === 'v' || name === 'f' || name === 't') into = undefined
      else if (name === 'rPh') phonetic--
      else if (name === 'c') {
        inCell = false
        const found = finish()
        if (found && on.cell(found) === false) stop = true
      }
    },
  }
}

// Leaving rows out

/** More than this is not held back to decide about it. */
const MAX_PROLOGUE = 1e6
const MAX_ROW = 2e6
/** Once this much of the rows had to be parsed, and far more than could be left out, looking costs more than it saves. */
const MAX_KEPT = 2e7
const ATTRIBUTE = `[^\\s=/<>"']+\\s*=\\s*(?:"[^"<]*"|'[^'<]*')`
/** The start of the rows, or before it something that could hide where they are. */
const BEFORE_ROWS = /<!|<\?(?!xml\s)[^>]*>|<\?xml\s[^>]*?encoding\s*=\s*["'](?!utf-8["'])[^"'>]*["']|<sheetData\s*>/i
/** Attributes of an `<f>`, none of them `t` or `ref`. */
const OTHERS = `(?:\\s+(?!(?:t|ref)[\\s=])${ATTRIBUTE})*`
const ARRAY = `t\\s*=\\s*(?:"array"|'array')`
/** A `ref` to cells of the row whose number is the first group. */
const OWN_ROW = `ref\\s*=\\s*(?:"[A-Z]+\\1(?::[A-Z]+\\1)?"|'[A-Z]+\\1(?::[A-Z]+\\1)?')`
const ROW_START = new RegExp(`<row((?:\\s+${ATTRIBUTE})*)\\s*(/?)>`, 'y')
const ROW_NUMBER = new RegExp(`^(?:\\s+(?!r[\\s=])${ATTRIBUTE})*\\s+r\\s*=\\s*["'](\\d+)["']`)
const ROW_END = /<\/row\s*>/g
const SPACE = /\s*/y
/**
 * A row, after its number and a line break, that leaves nothing behind for later rows: each cell that names its address
 * is in this row, and each `<f>` either has no text and no `ref`, or has a text and neither `t` nor `ref`, or is an array
 * formula for cells of this row. So the first cell of a shared formula, a what-if table or a taller array keeps its row.
 */
const LEAVES_NOTHING = new RegExp(
  `^(\\d+)\\n[^<]*(?:<(?:${[
    `c(?:\\s+(?:r\\s*=\\s*(?:"[A-Z]+\\1"|'[A-Z]+\\1')|(?!r[\\s=])${ATTRIBUTE}))*\\s*/?>`,
    `f(?:${OTHERS}\\s*>|(?:\\s+(?!ref[\\s=])${ATTRIBUTE})*\\s*/>|${OTHERS}(?:\\s+${ARRAY}${OTHERS}\\s+${OWN_ROW}|\\s+${OWN_ROW}${OTHERS}\\s+${ARRAY})${OTHERS}\\s*/?>)`,
    `(?!(?:c|f|row)[\\s/>])[A-Za-z]+(?:\\s+${ATTRIBUTE})*\\s*/?>`,
    `/[A-Za-z]+\\s*>`,
  ].join('|')})[^<]*)*$`,
)
/** A comment, CDATA, an instruction or a prefixed element: where a row ends is then not certain. */
const UNCLEAR = /<[!?]|<\/?[^\s<>/="']*:/
/** Thrown when rows were left out and the sheet then turns out to need reading whole. */
const UNSURE = new Error('read every row')

/** Takes the rows before `from` out of a sheet's text, which arrives cut anywhere. */
function skipRows(from: number) {
  let pieces: string[] = []
  let size = 0
  /** The end of what has arrived, to find a row's end that is cut in two. */
  let seam = ''
  /** Whether the held row is still short of its end. */
  let open = false
  let inRows = false
  let done = false
  /** Characters of rows left out, and of rows handed to the parser. */
  let left = 0
  let kept = 0
  let row = 0
  /** How far into the held row its end has been looked for. */
  let searched = 0
  return (chunk: string, last: boolean): string => {
    if (done) return chunk
    pieces.push(chunk)
    size += chunk.length
    seam = seam.slice(-5) + chunk
    // Joining a long row again for every piece would take longer than parsing it.
    if (open && !last && size <= MAX_ROW && !seam.includes('</row')) return ''
    open = false
    let held = pieces.join('')
    let at = 0
    let out = ''
    const everything = () => {
      done = true
      out += held.slice(at)
      pieces = []
      return out
    }
    const giveUp = () => {
      if (left) throw UNSURE
      return everything()
    }
    if (!inRows) {
      const found = BEFORE_ROWS.exec(held)
      if (!found) return last || held.length > MAX_PROLOGUE ? everything() : ''
      if (!found[0].startsWith('<sheetData')) return everything()
      inRows = true
      at = found.index + found[0].length
      out = held.slice(0, at)
    }
    for (;;) {
      SPACE.lastIndex = at
      SPACE.test(held)
      at = SPACE.lastIndex
      if (held.startsWith('</sheetData', at)) {
        // Whatever follows finds the parser on the same row as if it had read them all.
        if (left) out += `<row r="${row}"/>`
        return everything()
      }
      ROW_START.lastIndex = at
      const start = ROW_START.exec(held)
      if (!start) {
        // No tag holds a "<", so with another one further on this is not a row that is still arriving.
        if (at < held.length && (held[at] !== '<' || held.includes('<', at + 1))) return giveUp()
        break
      }
      const digits = ROW_NUMBER.exec(start[1]!)?.[1]
      const number = Number(digits)
      if (!(number > row)) return giveUp()
      if (number >= from) return everything()
      const body = ROW_START.lastIndex
      let end = body
      if (!start[2]) {
        ROW_END.lastIndex = Math.max(body, at + searched)
        if (!ROW_END.test(held)) {
          const tag = held.lastIndexOf('<')
          searched = Math.max(0, tag - at)
          open = !held.startsWith('</row', tag)
          break
        }
        end = ROW_END.lastIndex
      }
      if (LEAVES_NOTHING.test(`${digits}\n${held.slice(body, end)}`)) left += end - at
      else {
        const text = held.slice(at, end)
        if (UNCLEAR.test(text)) return giveUp()
        out += text
        kept += text.length
      }
      row = number
      at = end
      searched = 0
      // Right after a parsed row the parser is just where reading everything would have it.
      if (kept > MAX_KEPT && kept > 3 * left) return everything()
    }
    held = held.slice(at)
    pieces = [held]
    size = held.length
    at = 0
    return last || size > MAX_ROW ? giveUp() : out
  }
}

// Summing up a sheet

type Group = ColumnSummary['formulas'][number]
type Column = {
  summary: ColumnSummary
  /** Shared texts by index, other texts as they are. Dropped once there are too many different ones. */
  texts?: Map<number | string, number>
  groups: Map<string, Group>
}

/** `room` is how much more formula text may be kept. */
type Room = { left: number }

function summarise(sheet: RawSheet, book: RawBook, room: Room) {
  const columns = new Map<number, Column>()
  const links = new Map<string, number>()
  const linksOf = new Map<Group, string[]>()
  const sharedTargets = new Map<Shared, string[]>()
  const find = (formula: string) => [...new Set(listRefs(formula, sheet.name, book).map((r) => r.sheet))].filter((s) => s !== sheet.name)
  /** Copies of a shared formula all point at the same sheets, so it is looked at once. */
  function targets({ get, shared }: NonNullable<Found['formula']>) {
    if (!shared) return find(get())
    let to = sharedTargets.get(shared)
    if (!to) sharedTargets.set(shared, (to = find(shared.formula)))
    return to
  }
  const link = (to: string[], count: number) => to.forEach((s) => links.set(s, (links.get(s) ?? 0) + count))

  function countFormula(groups: Column['groups'], { row, col }: RawCell, formula: NonNullable<Found['formula']>) {
    let pattern = formula.pattern()
    let group = groups.get(pattern)
    if (!group) {
      const start = (): Group => {
        const example = room.left > 0 ? formula.get() : ''
        room.left -= example.length
        return { pattern, example, at: { sheet: sheet.name, row, col }, count: 0 }
      }
      if (room.left > 0 && groups.size < MAX_GROUPS) linksOf.set((group = start()), targets(formula))
      else {
        // Too many different formulas to list: count the rest together, but still follow each one's links.
        pattern = ''
        link(targets(formula), 1)
        group = groups.get('') ?? start()
      }
      groups.set(pattern, group)
    }
    group.count++
  }

  return {
    add({ cell, text, formula }: Found) {
      sheet.rowCount = Math.max(sheet.rowCount, cell.row)
      sheet.colCount = Math.max(sheet.colCount, cell.col)
      let column = columns.get(cell.col)
      if (!column) {
        column = { summary: { col: cell.col, header: null, filled: 0, numbers: 0, typed: 0, texts: 0, errors: 0, formulas: [] }, texts: new Map(), groups: new Map() }
        columns.set(cell.col, column)
      }
      const s = column.summary
      const { value } = cell
      s.filled++
      if (typeof value === 'number') {
        if (!formula && cell.arrayRef === undefined) s.typed++
        if (!s.numbers++ && cell.numFmt !== undefined) s.numFmt = cell.numFmt
        s.min = Math.min(s.min ?? value, value)
        s.max = Math.max(s.max ?? value, value)
      } else if (text !== undefined || (typeof value === 'string' && value !== '')) {
        s.texts++
        const key = text ?? (value as string)
        column.texts?.set(key, (column.texts.get(key) ?? 0) + 1)
        if (column.texts && column.texts.size > MAX_DISTINCT) delete column.texts
      } else if (value && typeof value === 'object') s.errors++
      if (formula) countFormula(column.groups, cell, formula)
    },
    wanted: () => [...columns.values()].flatMap((c) => [...(c.texts?.keys() ?? [])].filter((k) => typeof k === 'number')),
    finish(texts: Map<number, string>) {
      for (const { summary, texts: counts = new Map<number | string, number>(), groups } of [...columns.values()].sort((a, b) => a.summary.col - b.summary.col)) {
        const merged = new Map<string, number>()
        for (const [key, count] of counts) {
          const text = typeof key === 'number' ? texts.get(key)! : key
          merged.set(text, (merged.get(text) ?? 0) + count)
        }
        const common = [...merged].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]).slice(0, COMMON)
        if (common.length) summary.common = common
        summary.formulas = [...groups.values()].sort((a, b) => b.count - a.count)
        sheet.columns.push(summary)
      }
      for (const [group, to] of linksOf) link(to, group.count)
      sheet.sheetLinks = [...links].map(([to, count]) => ({ to, count })).sort((a, b) => b.count - a.count)
      setHeaders(sheet)
    },
  }
}

const isYear = (value: Value | undefined): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1900 && value <= 2100

/** Whether `row` names the numbers in the rows under it. Two columns are not enough: a form looks the same. */
function isHeader(row: RawCell[], below: RawCell[][]) {
  const years = row.map((c) => c.value).filter(isYear)
  if (row.length < 3 || !row.every((c) => typeof c.value === 'string' || isYear(c.value))) return false
  // A single number that could be a year is more likely an amount.
  if (years.length && (years.length < 2 || years.some((y, i) => i > 0 && y !== years[i - 1]! + 1))) return false
  const labels = new Map(row.map((c) => [c.col, c.value]))
  const numbers = below.map((r) => r.filter((c) => typeof c.value === 'number')).filter((r) => r.length)
  return numbers.length >= 2 && numbers.flat().every((c) => labels.has(c.col) && !(isYear(labels.get(c.col)) && isYear(c.value)))
}

/**
 * A table names its own columns. Elsewhere only the first row with at least three filled cells can be the header.
 * When it does not clearly look like one, the header stays empty: none is better than a wrong one.
 */
function setHeaders(sheet: RawSheet) {
  const headers = new Map<number, string>()
  const rows: RawCell[][] = []
  for (const cell of sheet.cells) {
    if (cell.value === undefined || cell.value === null || cell.value === '') continue
    if (rows.at(-1)?.[0]!.row === cell.row) rows.at(-1)!.push(cell)
    else if (cell.row > HEADER_ROWS + 5) break
    else rows.push([cell])
  }
  const first = rows.findIndex((row) => row.length >= 3)
  if (first >= 0 && isHeader(rows[first]!, rows.slice(first + 1, first + 6))) for (const cell of rows[first]!) headers.set(cell.col, String(cell.value))
  for (const table of [...sheet.tables].reverse()) {
    const area = table.headerRows ? parseArea(sheet.name, table.ref) : undefined
    if (area) table.columns.forEach((name, i) => headers.set(area.c1 + i, name))
  }
  for (const column of sheet.columns) column.header = headers.get(column.col) ?? null
}

// References outside the cells

/** Ranges a rule on `sqref` reads. A relative reference moves with each cell the rule covers. */
function ruleRefs(formula: string, sqref: string, sheet: string, book: RawBook): Area[] {
  const base = listRefs(formula, sheet, book)
  const covered = sqref.split(/\s+/).filter(Boolean).flatMap((ref) => parseArea(sheet, ref) ?? [])
  if (!covered.length) return base
  const rows = Math.max(...covered.map((a) => a.r2)) - Math.min(...covered.map((a) => a.r1))
  const cols = Math.max(...covered.map((a) => a.c2)) - Math.min(...covered.map((a) => a.c1))
  const moved = listRefs(shiftFormula(formula, rows, cols), sheet, book)
  // When the far end falls off the sheet, take everything from the start: too wide is safe here, too narrow is not.
  return base.map((a, i) => (moved.length === base.length ? { ...a, r2: Math.max(a.r2, moved[i]!.r2), c2: Math.max(a.c2, moved[i]!.c2) } : { ...a, r2: 1048576, c2: 16384 }))
}

const RULES = new Set(['conditionalFormatting', 'dataValidation', 'sparkline'])
/** Colour rules that look at all their cells to colour each one. */
const WHOLE_RULES = new Set(['colorScale', 'dataBar', 'iconSet', 'top10', 'aboveAverage', 'duplicateValues', 'uniqueValues'])
const RULE_TEXTS = new Set(['formula', 'formula1', 'formula2', 'f'])

function ruleReader(sheet: string, book: RawBook, add: (areas: Area[]) => void) {
  let sqref = ''
  let formulas: string[] = []
  let whole = false
  let into: 'formula' | 'sqref' | undefined
  return {
    open(name: string, a: Record<string, string>) {
      if (RULES.has(name)) [sqref, formulas, whole] = [a.sqref ?? '', [], false]
      else if (RULE_TEXTS.has(name)) {
        into = 'formula'
        formulas.push('')
      } else if (name === 'sqref') [into, sqref] = ['sqref', '']
      else if (name === 'cfRule') whole ||= WHOLE_RULES.has(a.type ?? '')
      else if (name === 'cfvo' && a.val) formulas.push(a.val) // The limit of a colour scale or data bar can be a cell.
    },
    text(t: string) {
      if (into === 'formula') formulas[formulas.length - 1] += t
      else if (into) sqref += t
    },
    close(name: string) {
      if (RULE_TEXTS.has(name) || name === 'sqref') into = undefined
      else if (RULES.has(name)) {
        if (whole) add(sqref.split(/\s+/).filter(Boolean).flatMap((ref) => parseArea(sheet, ref) ?? []))
        for (const f of formulas) {
          add(ruleRefs(f, sqref, sheet, book))
          book.rulesPick ||= picksCells(f, sheet, book)
        }
      }
    },
  }
}

/**
 * The sheets that each part belongs to, such as a chart in the drawing of a sheet. A list of links that cannot be read
 * is skipped, as none of these parts is needed for a number, and its sheet is put in `missed`.
 */
async function partOwners(file: Blob, zip: Zip, sheets: RawSheet[], missed: Set<string>, signal?: AbortSignal) {
  const owners = new Map<string, string[]>()
  for (const { name, path } of sheets) {
    const paths = new Set([path])
    // A set also gives what is added to it while it is gone through.
    for (const from of paths)
      try {
        for (const { type, target, external } of await readRelations(file, zip, from, signal)) {
          if (external) continue
          paths.add(target)
          // A chart that is linked but not there may have read other sheets.
          if (/^chart(ex)?$/i.test(type) && !zip.parts.has(partKey(target))) missed.add(name)
        }
      } catch (error) {
        if (!(error instanceof Refused)) throw error
        missed.add(name)
      }
    for (const own of paths) owners.set(partKey(own), [...(owners.get(partKey(own)) ?? []), name])
  }
  return owners
}

async function readOtherParts(file: Blob, zip: Zip, book: RawBook, addTo: (areas: Area[], from?: string) => void, signal?: AbortSignal) {
  const nowhere = ''
  const missed = new Set<string>()
  const owners = await partOwners(file, zip, book.sheets, missed, signal)
  for (const [key, part] of zip.parts) {
    const add = (areas: Area[]) => {
      // A chart or a pivot table stands on a sheet. Where that one is not found, it may be any of them.
      if (!owners.has(key) && !key.startsWith('xl/ctrlprops/')) for (const { name } of book.sheets) missed.add(name)
      for (const sheet of owners.get(key) ?? [undefined]) addTo(areas, sheet)
    }
    if (/^xl\/(charts|chartex)\/[^/]+\.xml$/.test(key)) {
      let formula: string | undefined
      await readXml(file, part, {
        open(name) {
          if (name === 'f') formula = ''
        },
        text(t) {
          if (formula !== undefined) formula += t
        },
        close(name) {
          if (name !== 'f' || formula === undefined) return
          add(listRefs(formula, nowhere, book))
          formula = undefined
        },
      }, undefined, signal)
    } else if (/^xl\/pivotcache\/pivotcachedefinition[^/]*\.xml$/.test(key))
      await readXml(file, part, {
        open(name, a) {
          if (name === 'cacheFields') return false
          if (name !== 'worksheetSource') return
          const sheet = a.sheet && `'${a.sheet.replaceAll("'", "''")}'!`
          add(listRefs(`${sheet ?? ''}${a.ref ?? a.name ?? ''}`, nowhere, book))
        },
      }, undefined, signal)
    else if (/^xl\/ctrlprops\/[^/]+\.xml$/.test(key))
      await readXml(file, part, {
        open(_, a) {
          for (const formula of [a.fmlaLink, a.fmlaRange]) if (formula) add(listRefs(formula, nowhere, book))
        },
      }, undefined, signal)
  }
  book.missedLinks = [...missed]
}

// Putting it together

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, '0')).join('')

type Options = { maxCells?: number; maxPart?: number; maxText?: number; onProgress?: (share: number) => void; signal?: AbortSignal }

async function read(file: Blob, { maxCells = MAX_CELLS, maxPart = MAX_PART, maxText = MAX_FORMULA_TEXT, onProgress, signal }: Options): Promise<RawBook> {
  const { pack, sheets, names, links, asShown } = await openPackage(file, signal)
  const { zip } = pack
  const book: RawBook = {
    big: [...zip.parts.values()].some((p) => p.unpacked > maxPart),
    cellCount: 0,
    sheets: sheets.map(({ name, path, hidden }) => ({ name, path, hidden, cells: [], merges: [], dataTables: [], tables: [], rowCount: 0, colCount: 0, columns: [], sheetLinks: [] })),
    names: names.map(({ name, scope, ref }) => ({ name, ...(scope !== undefined && sheets[scope] && { sheet: sheets[scope].name }), ref })),
    externalLinks: [],
    otherRefs: [],
    rulesPick: false,
    hasMacros: [...zip.parts.keys()].some((p) => p.endsWith('vbaproject.bin')) || sheets.some((s) => /macrosheet$/i.test(s.type)),
    date1904: pack.date1904,
    ...(asShown && { asShown }),
    fingerprint: await fingerprintOf(zip),
  }
  for (const path of links) book.externalLinks.push((await readRelations(file, zip, path, signal)).find((r) => r.external)?.target ?? path)
  // Tables come before cells, because formulas refer to them.
  for (const sheet of book.sheets)
    for (const relation of await readRelations(file, zip, sheet.path, signal)) if (relation.type === 'table') sheet.tables.push(await readTable(file, needPart(zip, relation.target), signal))

  const others = new Map<string, RawBook['otherRefs'][number]>()
  const addOthers = (areas: Area[], from?: string) =>
    areas.forEach((a) => {
      const ref = quoted(a)
      others.set(JSON.stringify([ref, from]), { ref, ...(from !== undefined && { from }) })
    })
  await readOtherParts(file, zip, book, addOthers, signal)

  const worksheets = book.sheets.map((sheet, i) => ({ sheet, part: needPart(zip, sheet.path), type: sheets[i]!.type }))
  const textPart = partOf(zip, pack.relations, 'sharedStrings')
  const total = worksheets.reduce((n, w) => n + w.part.packed, textPart?.packed ?? 0)
  let done = 0
  const onRead = (packed: number) => onProgress?.(Math.min(1, (done += packed) / total))

  let texts: { cell: RawCell; index: number }[] = []
  /** The last row each sheet keeps when the workbook turns out to be big. */
  const lastKept = new Map<RawSheet, number>()
  const room: Room = { left: maxText }
  function shrink() {
    book.big = true
    for (const sheet of book.sheets)
      sheet.cells = sheet.cells.filter((c) => {
        const keep = c.row <= (lastKept.get(sheet) ?? Infinity)
        if (!keep) room.left += c.formula?.length ?? 0
        return keep
      })
    const kept = new Set(book.sheets.flatMap((s) => s.cells))
    texts = texts.filter((t) => kept.has(t.cell))
  }

  const summaries = []
  for (const { sheet, part, type } of worksheets) {
    const summary = summarise(sheet, book, room)
    summaries.push(summary)
    const rules = ruleReader(sheet.name, book, (areas) => addOthers(areas, sheet.name))
    let rows = 0
    let lastRow = 0
    const handlers = sheetParser(pack, {
      cell(found) {
        const { cell, text } = found
        summary.add(found)
        if (cell.row !== lastRow) {
          lastRow = cell.row
          if (++rows === BIG_ROWS) lastKept.set(sheet, cell.row)
        }
        if (!book.big || (rows <= BIG_ROWS && room.left > 0)) {
          if (found.formula) room.left -= (cell.formula = found.formula.get()).length
          sheet.cells.push(cell)
          if (text !== undefined) texts.push({ cell, index: text })
        }
        book.cellCount++
        if ((book.cellCount > maxCells || room.left < 0) && !book.big) shrink()
      },
      open(name, a) {
        if (name === 'mergeCell' && a.ref) sheet.merges.push(a.ref)
        else rules.open(name, a)
      },
      text: rules.text,
      close: rules.close,
    })
    // Chart and dialog sheets have no cells to read.
    if (type === 'worksheet' || /macrosheet$/i.test(type)) await readXml(file, part, withDataTables(handlers, sheet), onRead, signal)
    else onRead(part.packed)
  }

  const wanted = new Set([...texts.map((t) => t.index), ...summaries.flatMap((s) => s.wanted())])
  const found = await readTexts(pack, wanted, true, onRead, signal)
  for (const { cell, index } of texts) cell.value = found.get(index)!
  for (const summary of summaries) summary.finish(found)
  book.otherRefs = [...others.values()]
  onProgress?.(1)
  return book
}

function withDataTables(handlers: Handlers, sheet: RawSheet): Handlers {
  return {
    ...handlers,
    open(name, a) {
      if (name === 'f' && a.t === 'dataTable' && a.ref) sheet.dataTables.push(a.ref)
      return handlers.open!(name, a)
    },
  }
}

async function readTable(file: Blob, part: Part, signal?: AbortSignal): Promise<RawSheet['tables'][number]> {
  const table = { name: '', ref: '', columns: [] as string[], headerRows: 1, totalsRows: 0 }
  await readXml(file, part, {
    open(name, a) {
      if (name === 'table') Object.assign(table, { name: a.displayName ?? a.name ?? '', ref: a.ref ?? '', headerRows: Number(a.headerRowCount ?? 1), totalsRows: Number(a.totalsRowCount ?? 0) })
      else if (name === 'tableColumn') table.columns.push(unescape(a.name ?? ''))
    },
    plain: true,
  }, undefined, signal)
  return table
}

export async function readBook(file: Blob, options: Options = {}): Promise<{ ok: true; book: RawBook } | { ok: false; refusal: Refusal }> {
  try {
    return { ok: true, book: await read(file, options) }
  } catch (error) {
    if (error instanceof Refused) return { ok: false, refusal: { code: error.code, ...REFUSALS[error.code] } }
    throw error
  }
}

/** Reads rows `from` to `to` of one sheet again, for workbooks too big to keep. */
/** The directory lists every part's name, size and checksum, so it changes whenever the content does. */
const fingerprintOf = async (zip: Zip) => hex(await crypto.subtle.digest('SHA-256', zip.directory))

/**
 * Reads something more of a file that is open, and says so when the file was saved again meanwhile: some browsers then
 * refuse to read it, and others give what is there now.
 */
export async function readAgain<T>(file: Blob, book: RawBook, read: () => Promise<T>): Promise<T> {
  const same = () => openZip(file).then(fingerprintOf).then((now) => now === book.fingerprint, () => false)
  let found: T
  try {
    found = await read()
  } catch (error) {
    if ((error as Error).name === 'AbortError' || (await same())) throw error
    throw new Error(CHANGED)
  }
  if (!(await same())) throw new Error(CHANGED)
  return found
}

export async function readRows(file: Blob, book: RawBook, sheet: string, from: number, to: number, signal?: AbortSignal): Promise<RawCell[]> {
  const { pack } = await openPackage(file, signal)
  const part = needPart(pack.zip, book.sheets.find((s) => s.name === sheet)?.path)
  async function pass(sift?: Handlers['sift']) {
    const cells: RawCell[] = []
    const texts: { cell: RawCell; index: number }[] = []
    const handlers = sheetParser(pack, {
      cell({ cell, text, formula }) {
        if (cell.row > to) return false
        if (cell.row < from) return
        if (formula) cell.formula = formula.get()
        cells.push(cell)
        if (text !== undefined) texts.push({ cell, index: text })
      },
    })
    await readXml(file, part, { ...handlers, ...(sift && { sift }) }, undefined, signal)
    return { cells, texts }
  }
  const { cells, texts } = await pass(skipRows(from)).catch((error: unknown) => {
    if (error !== UNSURE) throw error
    return pass()
  })
  const found = await readTexts(pack, new Set(texts.map((t) => t.index)), false, undefined, signal)
  for (const { cell, index } of texts) cell.value = found.get(index)!
  return cells
}
