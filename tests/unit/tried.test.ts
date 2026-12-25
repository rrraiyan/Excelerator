import { expect, test } from 'vitest'
import { hardRates, irr } from '../../src/engine/functions'
import { exact } from '../../src/engine/tried'

test('a lookup is exact only when the formula plainly says so', () => {
  const yes = ['VLOOKUP(A1,E1:F3,2,FALSE)', '_xlfn.XLOOKUP(A1,E1:E3,F1:F3)', '_xlfn.XLOOKUP(A1,E1:E3,F1:F3,,0,1)', '_xlfn.XLOOKUP(A1,E1:E3,F1:F3,0,,-1)', '_xlfn.XLOOKUP(A1,E1:E3,F1:F3,0,0,)', '_xlfn.XMATCH(A1,E1:E3,0,1)', '_xlfn.XMATCH(A1,E1:E3)', "VLOOKUP(A1,'My [1] sheet'!E1:F3,2,0)", 'VLOOKUP(A1,T[No],1,FALSE)']
  // A search that takes the list to be sorted, and a column name with an apostrophe or a quote in it.
  const no = ['_xlfn.XLOOKUP(A1,E1:E3,F1:F3,0,0,2)', '_xlfn.XLOOKUP(A1,E1:E3,F1:F3,0,0,-2)', '_xlfn.XMATCH(A1,E1:E3,0,2)', '_xlfn.XMATCH(A1,E1:E3,0,B1)', "VLOOKUP(A1,T['#No],1,FALSE)", "MATCH(A1,T[[#This Row],['#No]],0)", 'IFERROR(MATCH(4,T[5"],0)+VLOOKUP(A2,H2:I4,2)+MATCH(4,T[5"],0),0)']
  expect(yes.filter((f) => !exact(f))).toEqual([])
  expect(no.filter((f) => exact(f))).toEqual([])
})

test('counts the rates of return found the hard way', () => {
  const flows = [[-1000, 200, 300, 400, 250, 150]]
  const counted = (...args: Parameters<typeof irr>) => {
    const before = hardRates
    irr(...args)
    return hardRates - before
  }
  expect(counted(flows)).toBe(0)
  // More than 20 steps from so far off.
  expect(counted(flows, -0.99)).toBe(1)
  // Only the search for a change of sign finds these.
  expect(counted([[-1000, 5, 5, 5, 5, 5]])).toBe(1)
  // No rate at all.
  expect(counted([[1000, 5]])).toBe(0)
})
