// Streams one XML part of a workbook. Refuses what a workbook never contains: a DOCTYPE, extreme nesting, broken XML.
import { SaxesParser } from 'saxes'
import { type Part, readPart, Refused } from './zip'

export type Attributes = Record<string, string>
/** Names arrive without their prefix. `open` may return false to stop reading. */
export type Handlers = {
  open?: (name: string, attributes: Attributes) => boolean | void
  close?: (name: string) => void
  text?: (text: string) => void
  /** Leaves out `extLst`, where newer Excel versions reuse the names of older elements for other things. */
  plain?: boolean
  /** After `open` stops the reading, still unpacks the rest, so that a changed byte anywhere is found. */
  whole?: boolean
  /** Gets the text of a UTF-8 part before the parser does, and returns what the parser is to read. */
  sift?: (text: string, last: boolean) => string
}

const MAX_DEPTH = 256
const MAX_TEXT = 32e6

export const local = (name: string) => name.slice(name.indexOf(':') + 1)
/** The relationship id, whatever prefix the file uses for it. */
export const relationId = (attributes: Attributes) => attributes['r:id'] ?? Object.entries(attributes).find(([name]) => name.endsWith(':id'))?.[1]

export async function readXml(file: Blob, part: Part, { open, close, text, plain, whole, sift }: Handlers, onRead?: (packed: number) => void, signal?: AbortSignal) {
  const parser = new SaxesParser({ position: false })
  let depth = 0
  let quiet = 0
  let stopped = false
  /** Depth of the extLst being left out, or 0. */
  let hidden = 0
  parser.on('error', (error) => { throw new Refused('damaged', error.message) })
  parser.on('doctype', () => { throw new Refused('damaged', 'DOCTYPE') })
  parser.on('opentag', (tag) => {
    quiet = 0
    if (++depth > MAX_DEPTH) throw new Refused('damaged', 'nesting')
    if (stopped || hidden) return
    const name = local(tag.name)
    if (plain && name === 'extLst') hidden = depth
    else if (open?.(name, tag.attributes as Attributes) === false) stopped = true
  })
  parser.on('closetag', (tag) => {
    quiet = 0
    const leaving = depth-- === hidden
    if (leaving) hidden = 0
    else if (!stopped && !hidden) close?.(local(tag.name))
  })
  if (text) {
    parser.on('text', (t) => { if (!stopped && !hidden) text(t) })
    parser.on('cdata', (t) => { if (!stopped && !hidden) text(t) })
  }

  let decoder: TextDecoder | undefined
  await readPart(file, part, (bytes, last) => {
    if (stopped || (!decoder && !bytes.length && !last)) return
    decoder ??= new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8', { fatal: true })
    let chunk: string
    try {
      chunk = decoder.decode(bytes, { stream: !last })
    } catch {
      throw new Refused('damaged', 'text encoding')
    }
    if (sift && decoder.encoding === 'utf-8') chunk = sift(chunk, last)
    // Without tags the parser would keep collecting one endless text.
    if ((quiet += chunk.length) > MAX_TEXT) throw new Refused('damaged', 'endless text')
    parser.write(chunk)
    if (stopped) return whole ? undefined : false
    if (last) parser.close()
  }, onRead, signal)
}
