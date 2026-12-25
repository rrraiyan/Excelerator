import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { anySaved, deleteAll, keepSaved, type Pending, readSaved, writeSaved } from '../../src/store'

class Memory {
  items = new Map<string, string>()
  get length() {
    return this.items.size
  }
  key(i: number) {
    return [...this.items.keys()][i] ?? null
  }
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.items.set(key, value)
  }
  removeItem(key: string) {
    this.items.delete(key)
  }
}

let storage: Memory
beforeEach(() => vi.stubGlobal('localStorage', (storage = new Memory())))
afterEach(() => vi.unstubAllGlobals())

const empty = { notes: {}, names: {}, looked: {}, watched: {} }

test('one entry per workbook, holding only notes, names and checks looked at', () => {
  expect(writeSaved('aa', 'notes', 'Sales', 'ask Ann')).toEqual({ ok: true, saved: { notes: { Sales: 'ask Ann' }, names: {}, looked: {}, watched: {} } })
  writeSaved('aa', 'names', '["Sales",2,2]', 'Takings')
  expect([...storage.items.keys()]).toEqual(['excelerator:aa'])
  expect(JSON.parse(storage.getItem('excelerator:aa')!)).toEqual({ notes: { Sales: 'ask Ann' }, names: { '["Sales",2,2]': 'Takings' }, looked: {}, watched: {} })
  expect(readSaved('aa')).toEqual({ notes: { Sales: 'ask Ann' }, names: { '["Sales",2,2]': 'Takings' }, looked: {}, watched: {} })
  expect(readSaved('bb')).toEqual(empty)
})

test('an empty text removes the entry, and the last one removes the workbook’s', () => {
  writeSaved('aa', 'notes', 'Sales', 'x')
  writeSaved('aa', 'names', 'k', 'y')
  writeSaved('aa', 'notes', 'Sales', '  \n')
  expect(readSaved('aa')).toEqual({ notes: {}, names: { k: 'y' }, looked: {}, watched: {} })
  writeSaved('aa', 'names', 'k', '')
  expect(storage.length).toBe(0)
  expect(anySaved()).toBe(false)
})

test('each write reads the entry again, so that two tabs do not wipe each other’s work', () => {
  writeSaved('aa', 'notes', 'One', '1')
  // Another tab.
  storage.setItem('excelerator:aa', JSON.stringify({ notes: { One: '1', Two: '2' }, names: {} }))
  expect(writeSaved('aa', 'notes', 'Three', '3').saved.notes).toEqual({ One: '1', Two: '2', Three: '3' })
})

test('what does not have the right shape is ignored', () => {
  for (const stored of ['nonsense', 'null', '5', '"text"', '[1]', '{"notes":[1],"names":"x"}']) {
    storage.setItem('excelerator:aa', stored)
    expect(readSaved('aa'), stored).toEqual(empty)
  }
  storage.setItem('excelerator:aa', '{"notes":{"A":"a","B":5,"C":{"d":1}},"names":{"k":null},"other":1}')
  expect(readSaved('aa')).toEqual({ notes: { A: 'a' }, names: {}, looked: {}, watched: {} })
})

test('a sheet may be called what an object already has', () => {
  for (const sheet of ['__proto__', 'constructor']) writeSaved('aa', 'notes', sheet, sheet)
  expect(Object.entries(readSaved('aa').notes)).toEqual([['__proto__', '__proto__'], ['constructor', 'constructor']])
})

test('says when it could not save, and still gives the text back', () => {
  storage.setItem = () => {
    throw new Error('full')
  }
  expect(writeSaved('aa', 'notes', 'Sales', 'x')).toEqual({ ok: false, saved: { notes: { Sales: 'x' }, names: {}, looked: {}, watched: {} } })
})

test('storage that is not there is nothing saved', () => {
  vi.stubGlobal('localStorage', undefined)
  expect(readSaved('aa')).toEqual(empty)
  expect(anySaved()).toBe(false)
  expect(writeSaved('aa', 'notes', 'S', 'x').ok).toBe(false)
  expect(deleteAll()).toBe(false)
})

test('delete everything removes only our own keys', () => {
  storage.setItem('other', '1')
  writeSaved('aa', 'notes', 'S', 'x')
  writeSaved('bb', 'notes', 'S', 'y')
  expect(anySaved()).toBe(true)
  expect(deleteAll()).toBe(true)
  expect([...storage.items.keys()]).toEqual(['other'])
  expect(anySaved()).toBe(false)
})

test('a text that could not be stored stays until a later save stores it', () => {
  const pending: Pending = new Map()
  const set = storage.setItem
  storage.setItem = () => {
    throw new Error('full')
  }
  expect(keepSaved('aa', pending, 'notes', 'One', '1')).toEqual({ ok: false, saved: { notes: { One: '1' }, names: {}, looked: {}, watched: {} } })
  // Still there, and not stored.
  expect(keepSaved('aa', pending, 'names', 'k', 'n').saved).toEqual({ notes: { One: '1' }, names: { k: 'n' }, looked: {}, watched: {} })
  storage.setItem = set
  expect(keepSaved('aa', pending, 'notes', 'Two', '2')).toEqual({ ok: true, saved: { notes: { One: '1', Two: '2' }, names: { k: 'n' }, looked: {}, watched: {} } })
  expect(readSaved('aa')).toEqual({ notes: { One: '1', Two: '2' }, names: { k: 'n' }, looked: {}, watched: {} })
  expect(pending.size).toBe(0)
})

test('the checks looked at are kept like the rest', () => {
  expect(writeSaved('aa', 'looked', '["hidden","Old",1,1]', 'yes')).toEqual({ ok: true, saved: { notes: {}, names: {}, looked: { '["hidden","Old",1,1]': 'yes' }, watched: {} } })
  expect(readSaved('aa').looked).toEqual({ '["hidden","Old",1,1]': 'yes' })
  expect(anySaved()).toBe(true)
  writeSaved('aa', 'looked', '["hidden","Old",1,1]', '')
  expect(storage.length).toBe(0)
})
