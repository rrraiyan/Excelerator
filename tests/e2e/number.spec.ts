// One number: what it is made from, the way back to where it starts, and what is known about it.
import { expect, test, type Page } from '@playwright/test'
import { type FixtureExtras, MAIN, rel } from '../fixtures/make'
import { book, cafe, f, n, states, styles, text } from './books'
import { at, button, fold, grid, number, open, openSheet, panel, selected, sideways, title } from './page'

const path = (page: Page) => panel(page).getByRole('list', { name: 'How you got here' })
const lines = (page: Page) => panel(page).locator('.parts').getByRole('listitem')
const openResult = async (page: Page, name: string) => {
  await page.getByRole('region', { name: 'Results' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
  await expect(number(page, name)).toBeFocused()
}

test('from a result to a typed number by clicks alone, and all the way back both ways', async ({ page }) => {
  await open(page, cafe())
  await openResult(page, 'Profit, Year 1')
  await expect(panel(page)).toContainText('480,000')
  await expect(panel(page)).toContainText('Worked out on Summary, cell B2')
  await expect(page.getByTestId('state')).toHaveText('Same as Excel when we worked it out again')
  await expect(path(page)).toHaveCount(0)
  await expect(panel(page).getByRole('heading', { name: 'Total sales minus Total costs' })).toBeVisible()
  await expect(lines(page)).toHaveText(['Total sales6,480,000', '−minus Total costs6,000,000', 'Comes to480,000'])
  // The formula is there for who wants it.
  await expect(panel(page).getByText('=Profit!B2-Profit!B3')).toBeHidden()
  await fold(page, 'The Excel formula').click()
  await expect(panel(page).getByText('=Profit!B2-Profit!B3')).toBeVisible()
  await expect(panel(page).getByText('Works out Total sales on sheet Profit minus Total costs on sheet Profit.')).toBeVisible()

  await lines(page).getByRole('button', { name: /Total costs/ }).click()
  await expect(number(page, 'Total costs')).toBeFocused()
  await expect(path(page).getByRole('listitem')).toHaveText(['Profit, Year 1480,000'])
  await expect(panel(page).getByRole('heading', { name: 'These 3 added up' })).toBeVisible()
  await lines(page).getByRole('button', { name: /Supplies/ }).click()
  await expect(number(page, 'Supplies')).toBeFocused()
  await expect(panel(page)).toContainText('Typed on Costs, cell B4')
  await expect(panel(page)).toContainText('This is where it starts. Someone typed this number, so there is nothing further back.')
  await expect(path(page).getByRole('listitem')).toHaveText(['Profit, Year 1480,000', 'Total costs6,000,000'])

  await button(page, 'Back').click()
  await expect(number(page, 'Total costs')).toBeFocused()
  await button(page, 'Back').click()
  await expect(number(page, 'Profit, Year 1')).toBeVisible()
  await button(page, 'Back').click()
  await expect(panel(page)).toHaveCount(0)
  await expect(title(page, 'cafe.xlsx')).toBeFocused()

  for (const name of ['Profit, Year 1', 'Total costs', 'Supplies']) {
    await page.goForward()
    await expect(number(page, name)).toBeVisible()
  }
  await expect(path(page).getByRole('listitem')).toHaveCount(2)
  for (const name of ['Total costs', 'Profit, Year 1']) {
    await page.goBack()
    await expect(number(page, name)).toBeVisible()
  }
  await expect(path(page)).toHaveCount(0)
  await page.goBack()
  await expect(panel(page)).toHaveCount(0)
})

test('a step of the path is one press away, Back does what the browser does, and Close closes', async ({ page }) => {
  await open(page, cafe())
  await openResult(page, 'Profit, Year 1')
  await lines(page).getByRole('button', { name: /Total costs/ }).click()
  await lines(page).getByRole('button', { name: /Supplies/ }).click()
  await path(page).getByRole('button', { name: /^Profit, Year 1/ }).click()
  await expect(number(page, 'Profit, Year 1')).toBeFocused()
  await expect(path(page)).toHaveCount(0)
  // To where the person was before, as the browser's Back does.
  await button(page, 'Back').click()
  await expect(number(page, 'Supplies')).toBeFocused()
  await expect(path(page).getByRole('listitem')).toHaveCount(2)
  await page.goForward()
  await expect(number(page, 'Profit, Year 1')).toBeFocused()
  await button(page, 'Close').click()
  await expect(panel(page)).toHaveCount(0)
  await expect(title(page, 'cafe.xlsx')).toBeFocused()
})

test('a copied number opens where it is really worked out, and says where it was copied to', async ({ page }) => {
  await open(
    page,
    book('copies.xlsx', [
      { name: 'Work', cells: { A1: text('Sales'), B1: f('C1*D1', 200), C1: n(20), D1: n(10), A2: text('Rent'), B2: n(50) } },
      { name: 'Between', cells: { A1: text('Sales passed on'), B1: f('Work!B1', 200) } },
      { name: 'End', cells: { A1: text('Left'), B1: f('Between!B1-Work!B2', 150) } },
    ], styles),
  )
  await openResult(page, 'Left')
  await lines(page).getByRole('button', { name: /Sales passed on/ }).click()
  await expect(number(page, 'Sales')).toBeFocused()
  await expect(panel(page)).toContainText('Worked out on Work, cell B1')
  await expect(panel(page)).toContainText('Copied to Between, cell B1')
  await page.goBack()
  await page.goForward()
  await expect(panel(page)).toContainText('Copied to Between, cell B1')
  // A cell that only copies says so.
  await button(page, 'Close').click()
  await openSheet(page, 'Between')
  await at(page, 1, 2).click()
  await expect(panel(page).getByRole('heading', { name: 'Copied from' })).toBeVisible()
  await expect(lines(page)).toHaveCount(1)
})

test('lines with bars, numbers in the formula, and the words above them', async ({ page }) => {
  const cells = { A1: text('One'), B1: n(100), A2: text('Two'), B2: n(50), A3: text('Three'), B3: n(25) }
  const made = { A5: text('Sum'), B5: f('SUM(B1:B3)', 175), A6: text('Mean'), B6: f('AVERAGE(B1:B2)', 75), A7: text('Share'), B7: f('B2/B1', 0.5), A8: text('Dozen'), B8: f('B1*12', 1200), A9: text('Rest'), B9: f('B1-B2-B3', 25), A10: text('Both'), B10: f('B1-B2+B3', 75), A11: text('Mixed'), B11: f('B1*B2/B3', 200) }
  await open(page, book('lines.xlsx', [{ name: 'S', cells: { ...cells, ...made } }], styles))
  await openSheet(page, 'S')
  const words = { 5: 'These 3 added up', 6: 'The average of these 2', 7: 'Two divided by One', 8: 'One times 12', 9: 'The first minus the other 2', 10: 'Start with the first, then add or take away the others', 11: 'Multiplied and divided, in this order' }
  for (const [row, heading] of Object.entries(words)) {
    await at(page, Number(row), 2).click()
    await expect(panel(page).getByRole('heading', { name: heading, exact: true })).toBeVisible()
  }
  await at(page, 8, 2).click()
  await expect(lines(page).nth(1)).toHaveText('×times Written in the formula12')
  await expect(lines(page).nth(1).getByRole('button')).toHaveCount(0)
  await at(page, 5, 2).click()
  const widths = await panel(page).locator('.bar i').evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().width / bar.parentElement!.getBoundingClientRect().width))
  expect(widths.map((w) => Math.round(w * 100))).toEqual([100, 50, 25])
})

test('numbers that only look off because they are rounded say so', async ({ page }) => {
  const cells = { A1: text('One'), B1: n(1.4), A2: text('Two'), B2: n(1.4), A3: text('Three'), B3: n(3), A5: text('Sum'), B5: f('B1+B2', 2.8), A6: text('Clean'), B6: f('B3+B3', 6) }
  await open(page, book('rounded.xlsx', [{ name: 'S', cells }], styles))
  const rounded = panel(page).getByText('These numbers are shown rounded, so they can look a little off.')
  await openResult(page, 'Sum')
  await expect(lines(page)).toHaveText(['One1', '+plus Two1', 'Comes to3'])
  await expect(rounded).toBeVisible()
  await openResult(page, 'Clean')
  await expect(rounded).toHaveCount(0)
})

test('without a breakdown: the sentence, the cells it uses, and a block that opens to its list', async ({ page }) => {
  const cells = { A1: text('Total'), B1: f('MAX(C1:C362)', 1), A2: text('Longest'), B2: f('IF(C1>0,C2,C3)', 1), ...Object.fromEntries(Array.from({ length: 362 }, (_, i) => [`C${i + 1}`, n(1)])) }
  await open(page, book('block.xlsx', [{ name: 'S', cells }], styles))
  await openResult(page, 'Total')
  await expect(lines(page)).toHaveCount(0)
  await expect(panel(page).getByRole('heading', { name: 'It uses these cells' })).toBeVisible()
  await panel(page).getByRole('button', { name: /C1:C362/ }).click()
  await expect(number(page, 'Cells C1:C362')).toBeFocused()
  await expect(panel(page)).toContainText('362 filled cells on S')
  await expect(panel(page).locator('.list').getByRole('button')).toHaveCount(50)
  await expect(panel(page)).toContainText('and 312 more on the sheet')
  await panel(page).getByRole('button', { name: /C7/ }).click()
  await expect(panel(page)).toContainText('Typed on S, cell C7')
  await expect(path(page).getByRole('listitem')).toHaveText(['Total1', 'Cells C1:C362'])
  await button(page, 'Back').click()
  await expect(number(page, 'Cells C1:C362')).toBeVisible()
})

test('two cells with one label are told apart by their address, and an empty one says so', async ({ page }) => {
  await open(page, book('rent.xlsx', [{ name: 'S', cells: { A1: text('Rent'), B1: n(500), C1: n(400), E1: f('B1-C1+D1', 100) } }], styles))
  await openResult(page, 'Rent')
  await expect(lines(page)).toHaveText(['Rent B1500', '−minus Rent C1400', '+plus Rent D1empty', 'Comes to100'])
})

test('each state other than same as Excel appears in words, in the grid and on the number', async ({ page }) => {
  await open(page, states())
  await openSheet(page, 'S')
  await expect(at(page, 1, 2)).toHaveText('2')
  const says = async (row: number, inGrid: string, explained: string) => {
    await expect(at(page, row, 2)).toContainText(inGrid)
    await at(page, row, 2).click()
    await expect(page.getByTestId('state')).toHaveText(explained)
  }
  await says(2, 'not confirmed', 'We could not confirm this. You see the result from Excel.')
  await says(3, 'may change by itself', 'May change by itself, because it uses random numbers or today’s date. We did not compare it.')
  await says(4, 'no result stored', 'The file holds no result for this.')
  await at(page, 1, 2).click()
  await expect(page.getByTestId('state')).toHaveText('Same as Excel when we worked it out again')
})

test('the cells a number uses show their state', async ({ page }) => {
  await open(page, book('odd.xlsx', [{ name: 'S', cells: { A1: text('Half'), B1: { formula: '1/4', value: 0.25, style: 2 }, A2: text('Wrong'), B2: { formula: '1/4', value: 0.75, style: 2 }, A3: text('Sum'), B3: { formula: 'B1+B2', value: 1 } } }], styles))
  await openResult(page, 'Sum')
  await expect(lines(page).nth(1)).toContainText('We could not confirm this.')
  await expect(lines(page).nth(0)).not.toContainText('Same as Excel')
  await expect(lines(page).nth(0)).toContainText('Shown without its Excel format')
})

test('a filled cell says what fills it, and a formula is written as in Excel', async ({ page }) => {
  const xml =
    '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="C1"><f t="array" ref="C1:C2">A1:A2*2</f><v>2</v></c><c r="D1"><f>_xlfn.SINGLE(A1)</f><v>1</v></c></row>' +
    '<row r="2"><c r="A2"><v>2</v></c><c r="B2"><f t="dataTable" ref="B2:B3" dt2D="0" dtr="0" r1="A1"/><v>1</v></c><c r="C2"><v>4</v></c></row><row r="3"><c r="B3"><v>2</v></c></row></sheetData>'
  await open(page, book('filled.xlsx', [{ name: 'S', xml }]))
  await openSheet(page, 'S')
  const none = page.getByText('We cannot put this formula in plain words.')
  await at(page, 2, 3).click()
  await expect(panel(page)).toContainText('Filled by the formula in')
  await expect(none).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'C1', exact: true }).click()
  await expect(panel(page)).toContainText('on S, cell C1')
  await fold(page, 'The Excel formula').click()
  await expect(page.getByText('=A1:A2*2')).toBeVisible()
  await at(page, 3, 2).click()
  await expect(panel(page)).toContainText('Filled by a what-if table in Excel.')
  await expect(none).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'B2:B3', exact: true }).click()
  await expect(number(page, 'Cells B2:B3')).toBeVisible()
  // The card is still open, as it was left.
  await at(page, 1, 4).click()
  await expect(page.getByText('=@A1')).toBeVisible()
})

test('labels and formulas that look like HTML stay text', async ({ page }) => {
  const html = '<img src=x onerror=alert(1)>'
  const dialogs: string[] = []
  page.on('dialog', (d) => {
    dialogs.push(d.message())
    void d.dismiss()
  })
  await open(page, book('html.xlsx', [{ name: 'S', cells: { A1: { value: html }, B1: { formula: `"${html}"&"${'x'.repeat(220)}"`, value: html } } }]))
  await openSheet(page, 'S')
  await expect(at(page, 1, 1)).toHaveText(html)
  await at(page, 1, 2).click()
  await expect(number(page, html)).toBeVisible()
  await expect(panel(page).getByText(`Joins "${html}" and "xxx`)).toBeVisible()
  await fold(page, 'The Excel formula').click()
  await expect(page.getByText(`="${html}"`)).toBeVisible()
  await expect(page.locator('img')).toHaveCount(0)
  expect(dialogs).toEqual([])
  expect(await sideways(page)).toBe(0)
})

test('on a sheet, the grid follows the path and marks the number and what it uses', async ({ page }) => {
  await open(page, cafe())
  await openSheet(page, 'Profit')
  await at(page, 3, 2).click()
  await expect(number(page, 'Total costs')).toBeFocused()
  await lines(page).getByRole('button', { name: /Pay/ }).click()
  await expect(title(page, 'Costs')).toBeVisible()
  await expect(selected(page)).toHaveText('1,200,000')
  await expect(selected(page)).toHaveClass(/picked/)
  await expect(selected(page)).toHaveAccessibleDescription(/The number you picked/)
  await at(page, 2, 2).click()
  await openSheet(page, 'Costs')
  await expect(panel(page)).toHaveCount(0)
  await openSheet(page, 'Summary')
  await at(page, 2, 2).click()
  await expect(grid(page).locator('.used')).toHaveCount(0)
  await button(page, 'Close').click()
  await expect(grid(page).locator('.picked')).toHaveCount(0)
})

for (const width of [1280, 360])
  test(`closing a number opened from the grid goes back to its cell, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await open(page, cafe())
    await openSheet(page, 'Costs')
    for (const way of ['Close', 'Back']) {
      await at(page, 3, 2).click()
      await expect(number(page, 'Pay')).toBeFocused()
      await button(page, way).click()
      await expect(panel(page)).toHaveCount(0)
      await expect(title(page, 'Costs')).toBeVisible()
      await expect(grid(page)).toBeFocused()
      await expect(selected(page)).toHaveText('1,200,000')
      await expect(selected(page)).toBeInViewport()
      await grid(page).press('ArrowDown')
      await expect(selected(page)).toHaveText('4,200,000')
    }
    // On a sheet of the path, Close stays there.
    await openSheet(page, 'Profit')
    await at(page, 3, 2).click()
    await lines(page).getByRole('button', { name: /Rent/ }).click()
    await expect(number(page, 'Rent')).toBeFocused()
    await button(page, 'Close').click()
    await expect(selected(page)).toHaveText('600,000')
  })

test('days added to a date are never said to be rounded', async ({ page }) => {
  const formats: FixtureExtras = { rels: rel('rId900', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts><numFmt numFmtId="164" formatCode="d mmm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>` } }
  await open(page, book('dates.xlsx', [{ name: 'S', cells: { A1: text('Start'), B1: { value: 46050, style: 1 }, A2: text('Due'), B2: { formula: 'B1+7', value: 46057, style: 1 } } }], formats))
  await openSheet(page, 'S')
  await expect(at(page, 2, 2)).toHaveText('4 Feb')
  await at(page, 2, 2).click()
  await expect(lines(page)).toHaveCount(3)
  await expect(panel(page).getByText('shown rounded')).toHaveCount(0)
})

test('Show it on its sheet opens the sheet beside the number', async ({ page }) => {
  await open(page, cafe())
  await openResult(page, 'Profit, Year 1')
  await lines(page).getByRole('button', { name: /Total costs/ }).click()
  await button(page, 'Show it on its sheet').click()
  await expect(title(page, 'Profit')).toBeVisible()
  await expect(number(page, 'Total costs')).toBeVisible()
  await expect(path(page).getByRole('listitem')).toHaveCount(1)
  await expect(selected(page)).toHaveText('6,000,000')
  await expect(button(page, 'Show it on its sheet')).toHaveCount(0)
})

test('a narrow page shows the number in place of the page', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await open(page, cafe())
  await openSheet(page, 'Costs')
  await at(page, 2, 2).click()
  await expect(title(page, 'Rent')).toBeFocused()
  await expect(grid(page)).toHaveCount(0)
  await button(page, 'Show it on its sheet').click()
  await expect(title(page, 'Costs')).toBeVisible()
  await expect(selected(page)).toHaveText('600,000')
  await expect(selected(page)).toHaveClass(/picked/)
  await page.goBack()
  await expect(title(page, 'Rent')).toBeVisible()
  await button(page, 'Back').click()
  await expect(title(page, 'Costs')).toBeVisible()
})
