// The grid of a sheet: long sheets, column widths and texts that run on.
import { expect, test, type Page } from '@playwright/test'
import type { FixtureCell } from '../fixtures/make'
import { book, n, styles, text } from './books'
import { at, button, goTo, grid, inRail, number, open, openSheet, panel, selected, sideways, title } from './page'

const rowsInPage = (page: Page) => grid(page).getByRole('row').count()

/** `rows` numbers down column A. */
const long = (rows: number) => book('long.xlsx', [{ name: 'Long', xml: `<sheetData>${Array.from({ length: rows }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i + 1}</v></c></row>`).join('')}</sheetData>` }])

/** Far down, only some cells. */
const tall = () => book('tall.xlsx', [{ name: 'Tall', cells: { A1: { value: 'Top' }, A500000: { value: 'Middle' }, A1048576: { value: 'Bottom' }, XFD1048576: { value: 'Corner' } } }])

test('a sheet of 100,000 rows draws only the rows in view, and arrows move by one', async ({ page }) => {
  await open(page, long(100_000))
  await openSheet(page, 'Long')
  await grid(page).focus()
  await page.keyboard.press('Control+End')
  await expect(selected(page)).toHaveText('100000')
  await expect(selected(page)).toBeInViewport()
  expect(await rowsInPage(page)).toBeLessThan(200)
  for (const value of ['99999', '99998']) {
    await page.keyboard.press('ArrowUp')
    await expect(selected(page)).toHaveText(value)
  }
  await page.keyboard.press('ArrowDown')
  await expect(selected(page)).toHaveText('99999')
  // By the scroll bar too.
  await grid(page).evaluate((e) => (e.scrollTop = 0))
  await expect(at(page, 1, 1)).toBeInViewport()
  await grid(page).evaluate((e) => (e.scrollTop = e.scrollHeight))
  await expect(at(page, 100_000, 1)).toBeInViewport()
  expect(await rowsInPage(page)).toBeLessThan(200)
  // Back from a cell, the grid is where it was left.
  await grid(page).evaluate((e) => (e.scrollTop = 1_800_000))
  await expect(at(page, 50_001, 1)).toBeInViewport()
  await at(page, 50_005, 1).click()
  await expect(number(page, 'A50005')).toBeVisible()
  await page.goBack()
  await expect(title(page, 'Long')).toBeVisible()
  await expect(at(page, 50_001, 1)).toBeInViewport()
  await expect.poll(() => grid(page).evaluate((e) => e.scrollTop)).toBe(1_800_000)
})

test('a sheet of 1,048,576 rows and 16,384 columns reaches its last row and column', async ({ page }) => {
  await open(page, tall())
  await openSheet(page, 'Tall')
  await grid(page).focus()
  await grid(page).evaluate((e) => (e.scrollTop = e.scrollHeight))
  await expect(at(page, 1_048_576, 1)).toHaveText('Bottom')
  await expect(at(page, 1_048_576, 1)).toBeInViewport()
  await page.keyboard.press('Control+End')
  await expect(selected(page)).toHaveText('Corner')
  await expect(selected(page)).toBeInViewport()
  await page.keyboard.press('Home')
  await expect(selected(page)).toHaveText('Bottom')
  await page.keyboard.press('ArrowUp')
  await expect(grid(page).getByRole('rowheader', { name: '1048575', exact: true })).toBeVisible()
  await goTo(page, 'A500000')
  await expect(selected(page)).toHaveText('Middle')
  await expect(selected(page)).toBeInViewport()
  await grid(page).focus()
  await page.keyboard.press('ArrowDown')
  await expect(grid(page).getByRole('rowheader', { name: '500001', exact: true })).toBeInViewport()
  expect(await rowsInPage(page)).toBeLessThan(200)
  expect(await sideways(page)).toBe(0)
})

// Column widths

const widthOf = async (page: Page, col: number) => (await grid(page).getByRole('columnheader').and(page.locator(`[aria-colindex="${col + 1}"]`)).boundingBox())!.width
/** Whether the text of a cell is all there. */
const whole = (page: Page, row: number, col: number) => at(page, row, col).locator('span').evaluate((e) => e.scrollWidth <= e.clientWidth)

const LABEL = 'Total initial investment needed'
const TITLE = 'A very long title that says what this whole sheet of the plan is about'
const LATE = 'A label far down that is much longer than any of those in the first rows of this sheet'

const labelled = () =>
  book('labels.xlsx', [{ name: 'S', cells: { A1: { value: TITLE }, A2: { value: LABEL }, B2: { value: 5 }, D2: { value: 'x' }, E2: { value: 'y'.repeat(200) }, A600: { value: LATE }, B600: { value: 1 } } }])

test('columns are as wide as what stands in them, and a text with nothing to its right runs on', async ({ page }) => {
  await open(page, labelled())
  await openSheet(page, 'S')
  await expect(at(page, 2, 1)).toHaveText(LABEL)
  await expect.poll(() => widthOf(page, 1)).toBeGreaterThan(136)
  expect(await whole(page, 2, 1)).toBe(true)
  const column = await widthOf(page, 1)
  // The title does not count for the width, and is read in one piece over the empty cells.
  expect(column).toBeLessThan(280)
  expect(await whole(page, 1, 1)).toBe(true)
  expect((await at(page, 1, 1).locator('span').boundingBox())!.width).toBeGreaterThan(column)
  // A column of numbers has a little more room than an empty one.
  expect(await widthOf(page, 2)).toBe(96)
  expect(await widthOf(page, 3)).toBe(72)
  // E is the last column in use, so its text has to fit in it.
  expect(await widthOf(page, 5)).toBe(280)
  // Nothing jumps when rows with longer texts arrive.
  await goTo(page, 'A600')
  await expect(at(page, 600, 1)).toHaveText(LATE)
  expect(await widthOf(page, 1)).toBe(column)
  expect(await sideways(page)).toBe(0)
})

test('on a narrow page a column is at most 160 px wide', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await open(page, labelled())
  await openSheet(page, 'S')
  await expect.poll(() => widthOf(page, 1)).toBe(160)
  expect(await sideways(page)).toBe(0)
})

/** Long labels in A and numbers in B to D, with a long text low in B. `filled` puts a number to the right of that text. */
const table = (filled: boolean) => {
  const cells: Record<string, FixtureCell> = {}
  for (let row = 2; row <= 6; row++) Object.assign(cells, { [`A${row}`]: text(`${LABEL} in year ${row}`), [`B${row}`]: n(1000 * row), [`C${row}`]: n(2000 * row), [`D${row}`]: n(3000 * row) })
  Object.assign(cells, { B20: text(LATE), ...(filled && { C20: n(1) }), B22: text(LATE), D22: n(1) })
  return book('table.xlsx', [{ name: 'S', cells }], styles)
}
/** How wide the text of a cell is drawn. */
const drawn = async (page: Page, row: number, col: number) => (await at(page, row, col).locator('span').boundingBox())!.width

for (const filled of [false, true])
  test(`beside a number A to D show together, with a long text in B ${filled ? 'and C filled' : 'and C empty'}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await open(page, table(filled))
    await openSheet(page, 'S')
    await at(page, 2, 2).click()
    await expect(panel(page)).toContainText('Typed on S, cell B2')
    await expect.poll(() => widthOf(page, 1)).toBeGreaterThan(136)
    if (filled) {
      // The text has to stay in B, which grows to the cap for it.
      expect(await widthOf(page, 2)).toBe(200)
      await goTo(page, 'A20')
      expect(await drawn(page, 20, 2)).toBeLessThan(200)
    } else {
      expect(await widthOf(page, 2)).toBe(96)
      for (const col of [1, 2, 3, 4]) await expect(at(page, 2, col)).toBeInViewport({ ratio: 1 })
      expect(await grid(page).evaluate((e) => e.scrollLeft)).toBe(0)
      await goTo(page, 'A20')
      expect(await drawn(page, 20, 2)).toBeGreaterThan(200)
    }
    // It runs up to the next filled cell, and is cut there.
    const next = (await at(page, 22, 4).boundingBox())!.x
    const text = (await at(page, 22, 2).locator('span').boundingBox())!
    expect(text.x + text.width).toBeLessThanOrEqual(next)
    expect(text.x + text.width).toBeGreaterThan(next - 20)
    expect(await whole(page, 22, 2)).toBe(false)
  })

test('on a grid under 700 px a column is at most 200 px wide', async ({ page }) => {
  await open(page, table(true))
  await page.setViewportSize({ width: 640, height: 700 })
  await openSheet(page, 'S')
  await expect.poll(() => widthOf(page, 2)).toBe(200)
})

test('a number that does not fit its column shows as ####, and is still read in full', async ({ page }) => {
  await open(page, book('wide.xlsx', [{ name: 'S', cells: { A1: n(5), B1: text('x'), A600: n(123456789012) } }], styles))
  await openSheet(page, 'S')
  await expect(at(page, 1, 1)).toHaveText('5')
  await expect.poll(() => widthOf(page, 1)).toBe(96)
  await goTo(page, 'A600')
  const shown = at(page, 600, 1).locator('[aria-hidden="true"]')
  await expect(shown).toHaveText('####')
  await expect(at(page, 600, 1)).toContainText('123,456,789,012')
  await expect(grid(page).getByRole('gridcell', { name: '123,456,789,012', exact: true })).toBeVisible()
  expect(await widthOf(page, 1)).toBe(96)
})

test('long comments in the last column of a list count for its width', async ({ page }) => {
  const comment = 'Waiting for the second quote'
  await open(page, book('list.xlsx', [{ name: 'S', cells: { A1: text('Item'), B1: text('Comment'), A2: text('Oven'), B2: text(comment), A3: text('Till'), B3: text('Paid') } }]))
  await openSheet(page, 'S')
  await expect(at(page, 2, 2)).toHaveText(comment)
  await expect.poll(() => widthOf(page, 2)).toBeGreaterThan(136)
  expect(await whole(page, 2, 2)).toBe(true)
})

test('a text left of the view still runs into it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await open(page, book('run.xlsx', [{ name: 'S', cells: { A1: text(TITLE), A2: n(1), Z2: n(2) } }], styles))
  await openSheet(page, 'S')
  await expect(at(page, 1, 1)).toHaveText(TITLE)
  await grid(page).evaluate((e) => (e.scrollLeft = 150))
  await expect(at(page, 1, 3)).toBeInViewport()
  await expect(at(page, 1, 1).locator('span')).toBeInViewport()
})

test('rows that hold nothing at first give the widths when some arrive', async ({ page }) => {
  await open(page, book('late.xlsx', [{ name: 'S', cells: { A150: text(LABEL), B150: n(1) } }], styles))
  await openSheet(page, 'S')
  await goTo(page, 'B150')
  await expect(at(page, 150, 1)).toHaveText(LABEL)
  await expect.poll(() => widthOf(page, 1)).toBeGreaterThan(136)
  await expect(selected(page)).toBeInViewport({ ratio: 1 })
})

test('a sheet left before its first rows arrive still sizes its columns', async ({ page }) => {
  // Holds back the asks for rows until the test lets them go.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage as (this: Worker, message: unknown) => void
    const held: (() => void)[] = []
    Object.assign(window, { release: () => held.splice(0).forEach((send) => send()), held: () => held.length })
    Worker.prototype.postMessage = function (this: Worker, message: { ask?: { type: string } }) {
      if (message.ask?.type === 'rows') held.push(() => post.call(this, message))
      else post.call(this, message)
    } as typeof Worker.prototype.postMessage
  })
  await open(page, labelled())
  const held = () => page.evaluate(() => (window as unknown as { held: () => number }).held())
  // Planning the tour may have asked for rows too.
  const before = await held()
  await openSheet(page, 'S')
  await expect.poll(held).toBeGreaterThan(before)
  await inRail(page, 'Results')
  await page.evaluate(() => (window as unknown as { release: () => void }).release())
  await page.waitForTimeout(500)
  await openSheet(page, 'S')
  await expect(at(page, 2, 1)).toHaveText(LABEL)
  await expect.poll(() => widthOf(page, 1)).toBeGreaterThan(136)
})

test('a selected cell far to the right stays in view when the widths arrive', async ({ page }) => {
  const cells: Record<string, FixtureCell> = {}
  for (const letter of 'ABCDEFGHIJKL') cells[`${letter}2`] = { value: 'a fairly long label in this column' }
  cells.M2 = { value: { error: '#DIV/0!' } }
  await open(page, book('far.xlsx', [{ name: 'S', cells }]))
  await inRail(page, 'Worth checking')
  await button(page, 'Show me').click()
  await expect(selected(page)).toHaveText('#DIV/0!')
  await expect.poll(() => widthOf(page, 12)).toBeGreaterThan(136)
  await expect(selected(page)).toBeInViewport({ ratio: 1 })
})

test('the grid is no taller than 8,000,000 px', async ({ page }) => {
  await open(page, tall())
  await openSheet(page, 'Tall')
  expect(await grid(page).evaluate((e) => e.scrollHeight)).toBeLessThanOrEqual(8_000_000)
})

test('in a low window the keys and the address box bring the selected cell into the window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 })
  await open(page, long(5000))
  await openSheet(page, 'Long')
  await grid(page).focus()
  await page.evaluate(() => scrollTo(0, 0))
  await page.keyboard.press('Control+End')
  await expect(selected(page)).toHaveText('5000')
  await expect(selected(page)).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => scrollTo(0, 0))
  await goTo(page, 'A4000')
  await expect(selected(page)).toHaveText('4000')
  await page.keyboard.press('PageDown')
  await expect(selected(page)).toBeInViewport({ ratio: 1 })
})
