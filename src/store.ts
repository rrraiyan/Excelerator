// What the person typed or ticked about a workbook, kept in this browser. Nothing else from a file is stored.
import { VIEW_KEY } from './prefs'

const PREFIX = 'excelerator:'
/** The name of a workbook's entry, as the browser's `storage` event has it. */
export const storageKey = (fingerprint: string) => PREFIX + fingerprint
/** `notes` is keyed by sheet name or, for a number, by cell key, `names` by cell key, `looked` by check id and holds 'yes'. `watched` is keyed by cell key and holds 'yes', or 'no' for a main result that was taken off. */
export type Saved = { notes: Record<string, string>; names: Record<string, string>; looked: Record<string, string>; watched: Record<string, string> }

/** Only the texts of a plain object. What is in storage may be anything. */
const texts = (value: unknown): Record<string, string> =>
  Object.fromEntries(typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string') : [])

/** The keys of our own entries. */
const ours = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(PREFIX))

export function readSaved(fingerprint: string): Saved {
  try {
    const entry = JSON.parse(localStorage.getItem(PREFIX + fingerprint) ?? 'null') as Partial<Saved> | null
    return { notes: texts(entry?.notes), names: texts(entry?.names), looked: texts(entry?.looked), watched: texts(entry?.watched) }
  } catch {
    return { notes: {}, names: {}, looked: {}, watched: {} }
  }
}

/** Puts one note, name or tick in the entry, or takes it out when the text is empty. `ok` is false when the device did not keep it. */
export function writeSaved(fingerprint: string, kind: keyof Saved, id: string, text: string): { ok: boolean; saved: Saved } {
  // Read again, as another tab may have written since.
  const saved = readSaved(fingerprint)
  const entries = new Map(Object.entries(saved[kind]))
  if (text.trim()) entries.set(id, text)
  else entries.delete(id)
  saved[kind] = Object.fromEntries(entries)
  try {
    if (Object.values(saved).some((entries) => Object.keys(entries).length)) localStorage.setItem(PREFIX + fingerprint, JSON.stringify(saved))
    else localStorage.removeItem(PREFIX + fingerprint)
    return { ok: true, saved }
  } catch {
    return { ok: false, saved }
  }
}

/** Texts the device has not kept yet. */
export type Pending = Map<string, [kind: keyof Saved, id: string, text: string]>

/** Whether the device has not kept this text. */
export const isPending = (pending: Pending, kind: keyof Saved, id: string) => pending.has(JSON.stringify([kind, id]))

/** What is stored, with what could not be stored in its place. */
export function withPending(fingerprint: string, pending: Pending): Saved {
  const saved = readSaved(fingerprint)
  for (const [kind, id, text] of pending.values()) {
    const entries = new Map(Object.entries(saved[kind]))
    if (text.trim()) entries.set(id, text)
    else entries.delete(id)
    saved[kind] = Object.fromEntries(entries)
  }
  return saved
}

/** Stores this text and any that failed before. `ok` says whether this one is stored; the others stay pending until they are. */
export function keepSaved(fingerprint: string, pending: Pending, kind: keyof Saved, id: string, text: string): { ok: boolean; saved: Saved } {
  const own = JSON.stringify([kind, id])
  pending.set(own, [kind, id, text])
  for (const [entry, [k, i, t]] of pending) if (writeSaved(fingerprint, k, i, t).ok) pending.delete(entry)
  return { ok: !pending.has(own), saved: withPending(fingerprint, pending) }
}

export function anySaved() {
  try {
    return ours().length > 0
  } catch {
    return false
  }
}

/** False when the storage could not be reached. */
export function deleteAll() {
  try {
    for (const k of [...ours(), VIEW_KEY]) localStorage.removeItem(k)
    return true
  } catch {
    return false
  }
}
