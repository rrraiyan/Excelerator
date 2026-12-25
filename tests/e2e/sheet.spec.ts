// The page of a sheet: what it is, its grid by keyboard, and what its lists hold.
import { expect, test, type Page } from '@playwright/test'
import { type FixtureCell, MAIN, rel } from '../fixtures/make'
import { big, bigList, book, cafe, n, plan, simple, states, styles, text } from './books'
import { at, button, drop, fold, goTo, grid, number, open, openSheet, panel, rail, selected, title } from './page'

const page1 = (page: Page) => page.getByRole('main')

test('a sheet says what it does and what it is linked to', async ({ page }) => {
  await open(page, plan())
  await openSheet(page, 'Profit')
  await expect(title(page, 'Profit')).toBeFocused()
  await expect(page1(page)).toContainText('Works things out from other sheets. 2 formulas.')
  await expect(page1(page)).toContainText('Its own title: Profit and cash')
  const gets = page.getByRole('group', { name: 'Uses', exact: true })
  await expect(gets.getByRole('button')).toHaveText(['Loan', 'Sales', 'Costs'])
  await expect(page.getByRole('group', { name: 'Used by' }).getByRole('button')).toHaveText(['Summary'])
  await gets.getByRole('button', { name: 'Loan' }).click()
  await expect(title(page, 'Loan')).toBeFocused()
  await expect(page1(page)).toContainText('Other sheets use it. 1 typed number.')
  await expect(gets).toHaveCount(0)
  await openSheet(page, 'Suppliers')
  await expect(page1(page)).toContainText('Not linked to any other sheet.')
  await expect(page1(page)).toContainText('This sheet is hidden in Excel.')
  await openSheet(page, 'Summary')
  await expect(page1(page)).toContainText('Holds results. No other sheet uses them.')
})

test('the rail groups the sheets, marks the open one and ticks those that were opened', async ({ page }) => {
  await open(page, plan())
  await expect(rail(page).getByRole('heading')).toHaveText(['Sheets with results', 'Sheets that work things out', 'Sheets with typed numbers', 'Other sheets'])
  await expect(rail(page).getByRole('button', { name: /^Suppliers/ })).toContainText('hidden')
  await expect(rail(page).getByText('opened')).toHaveCount(0)
  await openSheet(page, 'Loan')
  await expect(rail(page).locator('[aria-current="page"]')).toContainText('Loan')
  await openSheet(page, 'Sales')
  await expect(rail(page).locator('[aria-current="page"]')).toContainText('Sales')
  await expect(rail(page).getByRole('button', { name: /^Loan.*opened/ })).toBeVisible()
  await expect(rail(page).getByText('opened')).toHaveCount(2)
  // Another file starts without ticks.
  await page.getByLabel('Choose a file').setInputFiles(cafe())
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await expect(rail(page).getByText('opened')).toHaveCount(0)
})

test('on a phone the rail is behind Menu, which closes after a choice, Escape and leaving it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await open(page, plan())
  const menu = button(page, 'Menu')
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(rail(page).getByRole('button', { name: /^Loan/ })).toBeHidden()
  await menu.click()
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  await rail(page).getByRole('button', { name: /^Loan/ }).click()
  await expect(title(page, 'Loan')).toBeFocused()
  await expect(rail(page).getByRole('button', { name: /^Sales/ })).toBeHidden()
  await menu.click()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await menu.click()
  await button(page, 'Open another file').focus()
  await page.keyboard.press('Tab')
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
})

test('the grid works by keyboard, and has a box to go to a cell', async ({ page }) => {
  await open(page, cafe())
  await openSheet(page, 'Costs')
  await expect(grid(page)).toHaveAttribute('aria-rowcount', /\d+/)
  await expect(grid(page).getByRole('columnheader', { name: 'B', exact: true })).toBeVisible()
  await expect(grid(page).getByRole('rowheader', { name: '3', exact: true })).toBeVisible()
  await expect(at(page, 3, 2)).toHaveText('1,200,000')
  await expect(at(page, 3, 2)).toHaveCSS('text-align', 'right')
  await expect(at(page, 3, 1)).toHaveCSS('text-align', 'start')
  await grid(page).focus()
  await expect(selected(page)).toHaveText('Running costs')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  await expect(selected(page)).toHaveText('600,000')
  await expect(grid(page)).toHaveAttribute('aria-activedescendant', (await selected(page).getAttribute('id'))!)
  await page.keyboard.press('Home')
  await expect(selected(page)).toHaveText('Rent')
  await page.keyboard.press('End')
  await expect(selected(page)).toHaveText('600,000')
  await page.keyboard.press('Control+End')
  await expect(selected(page)).toHaveText('4,200,000')
  await page.keyboard.press('Control+Home')
  await expect(selected(page)).toHaveText('Running costs')
  await page.keyboard.press('PageDown')
  await expect(selected(page)).not.toHaveText('Running costs')
  await page.keyboard.press('PageUp')
  await expect(selected(page)).toHaveText('Running costs')

  await goTo(page, 'B120')
  await expect(selected(page)).toBeInViewport()
  await expect(grid(page).getByRole('rowheader', { name: '120', exact: true })).toBeVisible()
  await goTo(page, 'row 5')
  await expect(page.getByText('That is not a cell address. Try one like B120.')).toBeVisible()
  await goTo(page, 'b2')
  await expect(selected(page)).toHaveText('600,000')
  await grid(page).focus()
  await page.keyboard.press('Enter')
  await expect(number(page, 'Rent')).toBeFocused()
  await at(page, 4, 2).click()
  await expect(number(page, 'Supplies')).toBeFocused()
  await page.goBack()
  await expect(number(page, 'Rent')).toBeVisible()
  await page.goBack()
  await expect(panel(page)).toHaveCount(0)
  await expect(title(page, 'Costs')).toBeVisible()
  await expect(selected(page)).toHaveText('600,000')
})

test('typed and worked out numbers differ in more than colour, and the key says how', async ({ page }) => {
  await open(page, plan())
  await openSheet(page, 'Costs')
  const key = page.locator('.key')
  await expect(key).toContainText('Typed')
  await expect(key).toContainText('Worked out')
  await expect(key).toContainText('Worth checking')
  await expect(key).not.toContainText('The number you picked')
  await expect(at(page, 4, 2)).toHaveAccessibleDescription('Typed')
  await expect(at(page, 5, 2)).toHaveAccessibleDescription('Worth checking')
  const mark = (row: number) => at(page, row, 2).evaluate((e) => getComputedStyle(e, '::before').content)
  expect(await mark(4)).not.toBe('none')
  expect(await mark(5)).not.toBe('none')
  expect(await mark(3)).toBe('none')
  await at(page, 5, 2).click()
  await expect(key).toContainText('The number you picked')
  // Its formula uses B2.
  await expect(at(page, 2, 2)).toHaveClass(/used/)
  await expect(at(page, 2, 2)).toHaveAccessibleDescription('Used by the number you picked')
  await expect(key).toContainText('Used by the number you picked')
})

test('a result that was not checked says so in the cell', async ({ page }) => {
  await page.context().route('**/*.wasm', (route) => route.abort())
  await open(page, states())
  await openSheet(page, 'S')
  await expect(at(page, 1, 2)).toContainText('not checked')
  await at(page, 1, 2).click()
  await expect(page.getByTestId('state')).toHaveText('Not checked')
})

test('a state all results share is said once, above the grid', async ({ page }) => {
  await page.context().route('**/*.wasm', (route) => route.abort())
  await open(page, cafe())
  await openSheet(page, 'Profit')
  await expect(page.getByText('All results in this workbook: not checked.')).toBeVisible()
  await expect(at(page, 2, 2)).toHaveText('6,480,000')
})

test('a value not shown as in Excel says so in the grid', async ({ page }) => {
  await open(page, book('odd.xlsx', [{ name: 'S', cells: { A1: text('Half'), B1: { formula: '1/4', value: 0.25, style: 2 }, A2: text('Wrong'), B2: { formula: '1/4', value: 0.75, style: 2 }, A3: text('Sum'), B3: { formula: 'B1+B2', value: 1 } } }], styles))
  await openSheet(page, 'S')
  await expect(at(page, 1, 2).locator('small')).toHaveText('not as in Excel')
  await expect(at(page, 2, 2).locator('small')).toHaveText('not confirmed, not as in Excel')
  for (const row of [1, 2]) expect(await at(page, row, 2).evaluate((e) => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth)).toBe(true)
})

test('with no sheet linked to another, the rail has one group, and a single sheet says it is the only one', async ({ page }) => {
  await open(page, book('apart.xlsx', ['Left', 'Right'].map((name) => ({ name, cells: { A1: n(1) } }))))
  await expect(rail(page).getByRole('heading')).toHaveText(['Sheets'])
  await openSheet(page, 'Left')
  await expect(page1(page)).toContainText('Not linked to any other sheet. 1 typed number.')
  await open(page, simple('one.xlsx'))
  await openSheet(page, 'Data')
  await expect(page1(page)).toContainText('The only sheet in this file. 1 typed number.')
})

test('near-identical sheet names open the right sheet', async ({ page }) => {
  const names = ['Plan 1', 'Plan l', 'বিক্রি', 'বিক্রী']
  await open(page, book('names.xlsx', names.map((name, i) => ({ name, cells: { A1: { value: `only on ${i}` } }, ...(i === 3 && { state: 'hidden' as const }) }))))
  for (const [i, name] of names.entries()) {
    await openSheet(page, name)
    await expect(at(page, 1, 1)).toHaveText(`only on ${i}`)
    await expect(page.getByText('This sheet is hidden in Excel.')).toHaveCount(i === 3 ? 1 : 0)
  }
})

// What the lists hold

test('a fold says what the lists hold', async ({ page }) => {
  await open(page, plan())
  await openSheet(page, 'Suppliers')
  const header = page.getByRole('columnheader', { name: 'Column in this list of 20 rows' })
  await expect(header).toBeHidden()
  await fold(page, 'What the lists hold').click()
  await expect(header).toBeVisible()
  await expect(page.getByRole('row', { name: 'Status Agreed 12, Waiting 5, Rejected 3 0' })).toBeVisible()
  await expect(page.getByRole('row', { name: 'Supplier All different 0' })).toBeVisible()
  await expect(page.getByRole('row', { name: 'Monthly cost Numbers from 1,200 to 1,219 0' })).toBeVisible()
  await expect(page.getByText('Row 23 has one filled cell and is not counted.')).toBeVisible()
  await openSheet(page, 'Loan')
  await expect(fold(page, 'What the lists hold')).toHaveCount(0)
})

/** Style 2 is a date, style 3 a clock time. */
const STYLED = {
  rels: rel('rId20', 'styles', 'styles.xml'),
  parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="3"/><xf numFmtId="14"/><xf numFmtId="20"/></cellXfs></styleSheet>` },
}

test('list columns say what they hold', async ({ page }) => {
  const cells: Record<string, FixtureCell> = {}
  const header = ['Due', 'Same', 'Code', 'Later', 'Empty', 'Mixed', 'Once', 'Kinds', 'Start']
  header.forEach((value, c) => (cells[`${'ABCDEFGHI'[c]}1`] = { value }))
  for (let i = 0; i < 40; i++) {
    const row = i + 2
    cells[`A${row}`] = { value: 45000 + i, style: 2 }
    cells[`B${row}`] = { value: 5 }
    cells[`C${row}`] = { value: `K${i % 37}` }
    cells[`D${row}`] = i ? { value: 1 } : { formula: 'B2' }
    cells[`F${row}`] = { value: i % 2 ? 'x' : 1 }
    if (!i) cells[`G${row}`] = { value: 'Late' }
    cells[`H${row}`] = i % 2 ? { value: 45000, style: 2 } : { value: 12 }
    cells[`I${row}`] = { value: (i + 1) / 48, style: 3 }
  }
  await open(page, book('holds.xlsx', [{ name: 'S', cells }], STYLED))
  await openSheet(page, 'S')
  await fold(page, 'What the lists hold').click()
  const holds = { Due: 'Dates from 3/15/2023 to 4/23/2023 0', Same: 'All show 5 0', Code: '37 different values 0', Later: 'Not known 0', Empty: 'Nothing 40', Mixed: 'Mixed values 0', Once: 'Only Late 39', Kinds: 'Different kinds of numbers 0', Start: 'Times from 0:30 to 20:00 0' }
  for (const [name, text] of Object.entries(holds)) await expect(page.getByRole('row', { name: `${name} ${text}` })).toBeVisible()
})

// Big books

test('a very large file counts list rows as a limit', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, bigList())
  await openSheet(page, 'People')
  await fold(page, 'What the lists hold').click()
  await expect(page.getByRole('columnheader', { name: 'Column in this list of up to 79 rows' })).toBeVisible()
  await expect(page.getByRole('row', { name: 'Name not counted not counted' })).toBeVisible()
})

test('a big workbook shows late rows, and says when a used cell was not read', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, big())
  await openSheet(page, 'People')
  await expect(page.getByText('All results in this workbook: not checked.')).toBeVisible()
  await expect(at(page, 2, 4)).toHaveText('5000')
  await goTo(page, 'A2900')
  await expect(at(page, 2900, 1)).toHaveText('Person 2900', { timeout: 30_000 })
  await expect(page.getByText('Reading the rows')).toHaveCount(0)
  await goTo(page, 'D2')
  await at(page, 2, 4).click()
  await expect(panel(page).getByRole('button', { name: /B2500.*open it to see its value/ })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('state')).toHaveText('Not checked')
  await panel(page).getByRole('button', { name: /B2500/ }).click()
  await expect(panel(page)).toContainText('Typed on People, cell B2500', { timeout: 30_000 })
  await expect(panel(page).locator('.now strong')).toHaveText('2500')
})

test('a second file opened while rows are read never shows the first file’s cells', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, big())
  await openSheet(page, 'People')
  await goTo(page, 'A2900')
  await expect(page.getByText('Reading the rows')).toBeVisible()
  await drop(page, book('second.xlsx', [{ name: 'People', cells: { A1: { value: 'Nobody' } } }]))
  await expect(title(page, 'second.xlsx')).toBeVisible()
  await openSheet(page, 'People')
  await expect(at(page, 1, 1)).toHaveText('Nobody')
  await page.waitForTimeout(3000)
  await expect(page.getByText(/Person/)).toHaveCount(0)
  // An entry of the first file shows the second file's summary, never the first one's cells.
  await page.goBack()
  await page.goBack()
  await expect(title(page, 'second.xlsx')).toBeVisible()
  await expect(page.getByText(/Person/)).toHaveCount(0)
})

test('an empty sheet still opens', async ({ page }) => {
  await open(page, book('empty.xlsx', [{ name: 'Blank', cells: {} }, { name: 'Full', cells: { A1: n(1) } }]))
  await openSheet(page, 'Blank')
  await expect(page1(page)).toContainText('No numbers and no formulas.')
  await expect(grid(page)).toBeVisible()
  await open(page, simple('one.xlsx'))
})
