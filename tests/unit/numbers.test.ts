import { expect, test } from 'vitest'
import { digitsIn, digitsOf, less, more, near, readNumber, scaleOf, written } from '../../src/ui/numbers'

test('the box takes numbers as people write them', () => {
  const plain = { '1,250.5': 1250.5, '(500)': -500, '-3': -3, '−3': -3, '12%': 0.12, ' 1250 ': 1250, '$1,200': 1200, '৳1,25,000': 125000, '.5': 0.5, '5.': 5, '(12%)': -0.12, '1e3': 1000, '-$5': -5 }
  for (const [text, value] of Object.entries(plain)) expect([text, readNumber(text, false)]).toEqual([text, value])
  // In a percent cell a bare number is a percentage.
  for (const [text, value] of Object.entries({ '12': 0.12, '12%': 0.12, '6.5': 0.065, '(1.1)': -0.011 })) expect([text, readNumber(text, true)]).toEqual([text, value])
  // 1,5 is one and a half to many people, so it is not taken for 15.
  for (const text of ['', 'abc', '1,5', '1.250,5', '1.2.3', '--3', '(-3)', '12 apples', '%', '.', '(5', '1e999', '1e308', '-1e308']) expect([text, readNumber(text, false)]).toEqual([text, undefined])
})

test('a number is written with the digits its cell shows', () => {
  expect(digitsOf('$3.40', 3.4, false)).toBe(2)
  expect(digitsOf('1,235', 1234.5678, false)).toBe(0)
  expect(digitsOf('(500.0)', -500, false)).toBe(1)
  expect(digitsOf('6.5%', 0.065, true)).toBe(1)
  expect(digitsOf('0', 0, false)).toBe(0)
  // The text is not the number: shown in thousands, or as a fraction. Then the number has its own digits.
  expect(digitsOf('1,235', 1234567.5, false)).toBe(1)
  expect(digitsOf('2 1/2', 2.5, false)).toBe(1)
  expect(digitsOf('1.5E-07', 0.00000015, false)).toBe(8)
  expect(written(3.4, 2, false)).toBe('3.40')
  expect(written(0.065, 1, true)).toBe('6.5%')
  expect(written(-1234.5, 0, false)).toBe('-1,235')
  expect(written(-0.001, 0, false)).toBe('0')
})

test('the slider goes from 0 to twice the number, or from twice a negative number to 0, in steps a person would choose', () => {
  const steps = ([value, digits, percent]: readonly [number, number, boolean]) => {
    const scale = scaleOf(value, digits, percent)
    return scale && [scale.low, scale.high, scale.step]
  }
  expect(steps([120, 0, false])).toEqual([0, 240, 2])
  expect(steps([3.4, 2, false])).toEqual([0, 6.8, 0.05])
  expect(steps([4200, 2, false])).toEqual([0, 8400, 100])
  expect(steps([-500, 0, false])).toEqual([-1000, 0, 10])
  expect(steps([0.065, 1, true])).toEqual([0, 0.13, 0.001])
  expect(steps([1.5e15, 0, false])).toEqual([0, 3e15, 2e13])
  expect(steps([0.0000004, 7, false])).toEqual([0, 0.0000008, 1e-7])
  // Never finer than the cell shows: three people do not become 3.05.
  expect(steps([3, 0, false])).toEqual([0, 6, 1])
  // Nothing to slide over, or no step that would show.
  expect(steps([0, 0, false])).toBeUndefined()
  expect(steps([0.0004, 2, false])).toBeUndefined()
})

test('Less and More go to the next step, stop at 0 and pass over the number itself', () => {
  const price = scaleOf(3.37, 2, false)!
  expect([more(price, 3.37), less(price, 3.37)]).toEqual([3.4, 3.35])
  expect([more(price, 3.35), less(price, 3.4)]).toEqual([3.37, 3.37])
  expect([less(price, 0.05), less(price, 0), less(price, 0.02), less(price, -1)]).toEqual([0, 0, 0, -1.05])
  // The box can go further than the slider, and from there More goes on.
  expect(more(price, 20)).toBe(20.05)
  const debt = scaleOf(-500, 0, false)!
  expect([more(debt, -10), more(debt, 0), less(debt, -500)]).toEqual([0, 0, -510])
  const rate = scaleOf(0.065, 1, true)!
  expect([more(rate, 0.065), less(rate, 0.065)]).toEqual([0.066, 0.064])
  // No dust such as 0.30000000000000004.
  const small = scaleOf(0.3, 1, false)!
  expect([more(small, 0.2), more(small, 0.5)]).toEqual([0.3, 0.6])
})

test('a place on the slider is a step, the number itself or an end', () => {
  const price = scaleOf(3.37, 2, false)!
  expect([near(price, 3.36), near(price, 3.352), near(price, 4.111), near(price, 6.74), near(price, 0)]).toEqual([3.37, 3.37, 4.1, 6.74, 0])
  expect(near(price, 3.29)).toBe(3.3)
})

test('very small and very large numbers are written with a power of ten, which is read back', () => {
  const cases: [number, boolean, string][] = [[1e-25, false, '1E-25'], [-2.5e-30, false, '-2.5E-30'], [1e-25, true, '1E-23%'], [1e21, false, '1E+21'], [1.5e300, false, '1.5E+300']]
  for (const [value, percent, text] of cases) {
    expect(written(value, digitsIn(value, percent), percent)).toBe(text)
    expect(readNumber(text, percent)).toBe(value)
  }
  expect(written(0.5, 25, false)).toBe('0.50000000000000000000')
  // The largest number a cell of Excel takes.
  expect(readNumber('9.99999999999999E+307', false)).toBe(9.99999999999999e307)
  const large = scaleOf(9e307, 0, false)!
  expect([large.high, more(large, 9.9e307)]).toEqual([9.99999999999999e307, 9.99999999999999e307])
})
