// Reads a zip in pieces, straight from the Blob, with limits against zip bombs.
import { Inflate } from 'fflate'
import type { Refusal } from '../types'

export const LIMITS = { file: 500e6, unpacked: 4e9, parts: 10_000 }

/** Thrown when a file must not be opened. Anything else that throws is a bug. */
export class Refused extends Error {
  constructor(readonly code: Refusal['code'], detail: string = code) {
    super(detail)
  }
}

export type Part = { name: string; method: number; packed: number; unpacked: number; offset: number; crc: number }
export type Zip = { parts: Map<string, Part>; directory: Uint8Array<ArrayBuffer> }

const PIECE = 1 << 20
/** Packed bytes unpacked in one go. They can grow a thousandfold. */
const STEP = 1 << 14
/** Unpacked bytes handed over in one go. Few, because a few bytes can ask for a long shared formula. */
const HAND = 1 << 12
const YIELD_MS = 50

export const bytesOf = async (file: Blob, from: number, to: number) => new Uint8Array(await file.slice(Math.max(0, from), to).arrayBuffer())
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
/** Part names are case-insensitive. */
export const partKey = (name: string) => name.replaceAll('\\', '/').replace(/^\//, '').toLowerCase()

/** Zip64 values follow each other in the extra field, only for the fields that are full. */
function wideValues(extra: Uint8Array): bigint[] {
  const v = viewOf(extra)
  for (let i = 0; i + 4 <= extra.length; i += 4 + v.getUint16(i + 2, true))
    if (v.getUint16(i, true) === 1) {
      const count = Math.floor(Math.min(v.getUint16(i + 2, true), extra.length - i - 4) / 8)
      return Array.from({ length: Math.min(count, 3) }, (_, n) => v.getBigUint64(i + 4 + n * 8, true))
    }
  return []
}

async function findDirectory(file: Blob) {
  const start = Math.max(0, file.size - 65_557)
  const tail = await bytesOf(file, start, file.size)
  const v = viewOf(tail)
  for (let i = tail.length - 22; i >= 0; i--) {
    if (v.getUint32(i, true) !== 0x06054b50 || i + 22 + v.getUint16(i + 20, true) > tail.length) continue
    const plain = { count: v.getUint16(i + 10, true), size: v.getUint32(i + 12, true), offset: v.getUint32(i + 16, true) }
    if (i < 20 || v.getUint32(i - 20, true) !== 0x07064b50) return plain
    const at = Number(v.getBigUint64(i - 12, true))
    const wide = viewOf(await bytesOf(file, at, at + 56))
    if (wide.byteLength < 56 || wide.getUint32(0, true) !== 0x06064b50) throw new Refused('damaged', 'zip64 directory')
    return { count: Number(wide.getBigUint64(32, true)), size: Number(wide.getBigUint64(40, true)), offset: Number(wide.getBigUint64(48, true)) }
  }
  throw new Refused('damaged', 'no zip directory')
}

export async function openZip(file: Blob): Promise<Zip> {
  const { count, size, offset } = await findDirectory(file)
  if (count > LIMITS.parts) throw new Refused('too-big', 'too many parts')
  if (offset + size > file.size || size > 16e6) throw new Refused('damaged', 'zip directory')
  const directory = await bytesOf(file, offset, offset + size)
  const v = viewOf(directory)
  const parts = new Map<string, Part>()
  let total = 0
  let i = 0
  for (let n = 0; n < count; n++) {
    if (i + 46 > size || v.getUint32(i, true) !== 0x02014b50) throw new Refused('damaged', 'zip directory entry')
    const nameEnd = i + 46 + v.getUint16(i + 28, true)
    const extraEnd = nameEnd + v.getUint16(i + 30, true)
    const next = extraEnd + v.getUint16(i + 32, true)
    if (next > size) throw new Refused('damaged', 'zip directory entry')
    if (v.getUint16(i + 8, true) & 1) throw new Refused('password', 'encrypted zip')
    const wide = wideValues(directory.subarray(nameEnd, extraEnd))
    const field = (at: number) => {
      const value = v.getUint32(at, true)
      return value === 0xffffffff && wide.length ? Number(wide.shift()) : value
    }
    const name = new TextDecoder().decode(directory.subarray(i + 46, nameEnd))
    const unpacked = field(i + 24)
    const packed = field(i + 20)
    const part = { name, method: v.getUint16(i + 10, true), packed, unpacked, offset: field(i + 42), crc: v.getUint32(i + 16, true) }
    if (parts.has(partKey(name))) throw new Refused('damaged', 'two parts with one name')
    parts.set(partKey(name), part)
    total += unpacked
    i = next
  }
  if (total > LIMITS.unpacked) throw new Refused('too-big', 'unpacked size')
  return { parts, directory }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
function addCrc(crc: number, bytes: Uint8Array) {
  for (let i = 0; i < bytes.length; i++) crc = CRC[(crc ^ bytes[i]!) & 255]! ^ (crc >>> 8)
  return crc
}

/** Lets messages, timers and cancel requests in. */
const breathe = () => new Promise<void>((done) => setTimeout(done, 0))

/**
 * Unpacks one part, handing over small pieces. Stops early when `onBytes` returns false.
 * `onRead` gets the number of packed bytes read each time.
 */
export async function readPart(file: Blob, part: Part, onBytes: (bytes: Uint8Array, last: boolean) => boolean | void, onRead?: (packed: number) => void, signal?: AbortSignal) {
  const head = await bytesOf(file, part.offset, part.offset + 30)
  if (head.length < 30 || viewOf(head).getUint32(0, true) !== 0x04034b50) throw new Refused('damaged', 'zip entry header')
  const start = part.offset + 30 + viewOf(head).getUint16(26, true) + viewOf(head).getUint16(28, true)
  if (start + part.packed > file.size) throw new Refused('damaged', 'zip entry outside the file')
  if (part.method !== 0 && part.method !== 8) throw new Refused('damaged', 'unknown compression')

  let seen = 0
  let crc = -1
  let go = true
  let rested = performance.now()
  const receive = async (bytes: Uint8Array, last: boolean) => {
    seen += bytes.length
    if (seen > part.unpacked || (last && seen !== part.unpacked)) throw new Refused('damaged', 'size differs from the zip directory')
    for (let at = 0; go && (at < bytes.length || (last && at === 0)); at += HAND) {
      const piece = bytes.subarray(at, at + HAND)
      const end = last && at + HAND >= bytes.length
      crc = addCrc(crc, piece)
      // Before the last piece is used, so that a changed file is never shown.
      if (end && ~crc >>> 0 !== part.crc) throw new Refused('damaged', 'checksum')
      if (onBytes(piece, end) === false) go = false
      if (performance.now() - rested > YIELD_MS) {
        await breathe()
        signal?.throwIfAborted()
        rested = performance.now()
      }
    }
  }
  let ready: [Uint8Array, boolean][] = []
  const inflate = part.method === 8 ? new Inflate((bytes, last) => ready.push([bytes, last])) : undefined
  // An empty stored part still has to report its end.
  if (part.packed === 0) await receive(new Uint8Array(), true)
  for (let from = 0; from < part.packed && go; from += PIECE) {
    signal?.throwIfAborted()
    const piece = await bytesOf(file, start + from, start + Math.min(from + PIECE, part.packed))
    for (let at = 0; at < piece.length && go; at += STEP) {
      const bytes = piece.subarray(at, at + STEP)
      const last = from + at + bytes.length >= part.packed
      if (!inflate) ready.push([bytes, last])
      else
        try {
          inflate.push(bytes, last)
        } catch (error) {
          // fflate's own errors carry a numeric code.
          if (error instanceof Error && typeof (error as { code?: unknown }).code === 'number') throw new Refused('damaged', error.message)
          throw error
        }
      for (const [unpacked, end] of ready) await receive(unpacked, end)
      ready = []
    }
    onRead?.(piece.length)
  }
}
