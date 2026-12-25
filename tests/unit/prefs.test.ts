import { expect, test } from 'vitest'
import { readPrefs, zoomStep } from '../../src/prefs'

const usual = { menu: false, details: false, compact: false, zoom: 1, cards: {} }

test('anything in storage gives a page that works', () => {
  for (const text of [null, '', 'null', '7', '[]', '{"cards":[1]}', '{"zoom":99,"menu":"yes","menuWidth":"wide"}', '{']) expect(readPrefs(text), String(text)).toEqual(usual)
  expect(readPrefs('{"menu":true,"menuWidth":9999,"detailsWidth":1,"zoom":1.5,"cards":{"a":false,"b":3}}')).toEqual({ ...usual, menu: true, menuWidth: 440, detailsWidth: 300, zoom: 1.5, cards: { a: false } })
})

test('zoom goes one size at a time and stops at the ends', () => {
  expect([zoomStep(1, 1), zoomStep(1, -1), zoomStep(2, 1), zoomStep(0.5, -1)]).toEqual([1.25, 0.9, 2, 0.5])
})
