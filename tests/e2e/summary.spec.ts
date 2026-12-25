// The first page of an open file: its results and how far to trust them. And how its sheets fit together, on the map.
import { expect, test, type Page } from '@playwright/test'
import { type FixtureExtras, MAIN, rel } from '../fixtures/make'
import { answer, big, bigList, book, cafe, f, n, noResult, plan, simple, styles, text } from './books'
import { button, choose, inRail, number, open, rail, title, toSheets, pressBox } from './page'

const section = (page: Page, name: string) => page.getByRole('region', { name })
const results = (page: Page) => section(page, 'Results')
const trust = (page: Page) => section(page, 'Can you trust it?')
const flow = (page: Page) => section(page, 'How the sheets fit together')
const box = (page: Page, sheet: string) => flow(page).getByRole('listitem').getByRole('button', { name: new RegExp(`^${sheet}`) })

test('shows counts, and the results with the number format of Excel', async ({ page }) => {
  await open(page, plan())
  await expect(page.getByText('8 sheets with 25 typed numbers and 9 formulas.')).toBeVisible()
  const list = results(page).getByRole('listitem')
  await expect(list).toHaveCount(2)
  await expect(list.first()).toContainText('Profit, Year 1')
  await expect(list.first()).toContainText('412,000')
  await expect(results(page)).toContainText('Press one to see what it is made of.')
  await expect(results(page)).toContainText('These look like the final answers in your file: almost nothing else is worked out from them.')
  await expect(results(page)).toContainText('names are the text next to them')
  await list.first().getByRole('button').click()
  await expect(number(page, 'Profit, Year 1')).toBeFocused()
  // The page stays, and shows which one is open.
  await expect(title(page, 'Cafe plan 2027.xlsx')).toBeVisible()
  await expect(list.first().getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  await expect(list.last().getByRole('button')).toHaveAttribute('aria-pressed', 'false')
})

// Can you trust it?

test('all results the same', async ({ page }) => {
  await open(page, plan())
  await expect(trust(page)).toContainText('We worked out all 9 formulas again and got the same answers as Excel.')
  // Saving does not exist yet, so the page says nothing about it.
  await expect(page.getByText(/saving is switched off/)).toHaveCount(0)
  await choose(page, answer(21, 42))
  await expect(trust(page)).toContainText('We worked out the one formula again and got the same answer as Excel.')
})

test('a result we could not confirm shows the value Excel stored, and says so', async ({ page }) => {
  await open(page, answer(21, 43))
  await expect(trust(page)).toContainText('We could not confirm 1 result. You see the one from Excel.')
  const result = results(page).getByRole('button', { name: /^Answer/ })
  await expect(result).toContainText('43')
  await expect(result).not.toContainText('42')
  await expect(result).toContainText('We could not confirm this. You see the result from Excel.')
})

test('some the same and some not: each is counted', async ({ page }) => {
  await open(page, book('mixed.xlsx', [{ name: 'S', cells: { A1: text('Good'), B1: f('1+1', 2), A2: text('Wrong'), B2: f('1+2', 7), A3: text('Dice'), B3: f('RAND()', 0.5), A4: text('Empty'), B4: f('1+3') } }]))
  await expect(trust(page).getByRole('list').first().getByRole('listitem')).toHaveText([
    '1 of 4 results is the same as in Excel.',
    'We could not confirm 1 result. You see the one from Excel.',
    '1 result may change by itself, because it uses random numbers or today’s date. We did not compare it.',
    '1 result is missing in the file.',
  ])
})

test('a file without stored results says what to do', async ({ page }) => {
  await open(page, answer(21))
  await expect(trust(page)).toContainText('This file holds formulas but no results.')
  await expect(trust(page)).toContainText('Open it in Excel, save it once, then open it here again.')
  await expect(results(page)).toContainText('The file holds no results, so there are none to show here.')
})

const dice = () => book('dice.xlsx', [{ name: 'Game', cells: { A1: text('Throw'), B1: f('RAND()*6', 3), A2: text('Twice'), B2: f('RAND()*12', 7) } }])

test('results that use random numbers were not compared', async ({ page }) => {
  await open(page, dice())
  await expect(trust(page)).toContainText('2 results may change by themselves, because they use random numbers or today’s date. We did not compare them.')
  await expect(results(page).getByRole('button', { name: /^Throw/ })).toContainText('May change by itself, because it uses random numbers or today’s date. We did not compare it.')
  await choose(page, book('one.xlsx', [{ name: 'Game', cells: { A1: text('Throw'), B1: f('RAND()', 0.5) } }]))
  await expect(trust(page)).toContainText('1 result may change by itself, because it uses random numbers')
})

test('a file without formulas says one calm sentence and nothing about results', async ({ page }) => {
  await open(page, simple('typed.xlsx'))
  await expect(page.getByText('1 sheet with 1 typed number and no formulas.')).toBeVisible()
  await expect(trust(page)).toContainText('This file has no formulas, so there is nothing to work out again.')
  await expect(results(page)).toHaveCount(0)
})

const MISSING = 'The calculator could not be loaded, so you see the results stored in the file. Load this page again to try once more.'

for (const part of ['**/*.wasm', '**/assets/engine-*.js'])
  test(`when ${part} does not load, the stored results are shown as not checked`, async ({ page }) => {
    await page.context().route(part, (route) => route.abort())
    await open(page, answer(21, 43))
    await expect(trust(page)).toContainText('1 result was not checked.')
    await expect(trust(page)).toContainText(MISSING)
    const result = results(page).getByRole('button', { name: /^Answer/ })
    await expect(result).toContainText('43')
    await expect(result).toContainText('Not checked')
  })

test('without stored results, nothing is said about showing them', async ({ page }) => {
  await page.context().route('**/*.wasm', (route) => route.abort())
  await open(page, answer(21))
  await expect(trust(page)).toContainText('This file holds formulas but no results.')
  await expect(page.getByText(MISSING)).toHaveCount(0)
})

test('a workbook with macros says that they were not run', async ({ page }) => {
  await open(page, book('macros.xlsm', [{ name: 'S', cells: { A1: text('Two'), B1: f('1+1', 2) } }], { parts: { 'xl/vbaProject.bin': 'x' } }))
  await expect(trust(page)).toContainText('This file has macros, which are small programs. They were not run, so what they would do is not shown here.')
})

test('macros are named also without formulas and without stored results', async ({ page }) => {
  const parts = { 'xl/vbaProject.bin': 'x' }
  const words = 'This file has macros, which are small programs. They were not run, so what they would do is not shown here.'
  await open(page, book('typed.xlsm', [{ name: 'S', cells: { A1: n(1) } }], { parts }))
  await expect(trust(page)).toContainText('This file has no formulas')
  await expect(trust(page)).toContainText(words)
  await choose(page, book('none.xlsm', [{ name: 'S', cells: { A1: f('1+1') } }], { parts }))
  await expect(trust(page)).toContainText('This file holds formulas but no results.')
  await expect(trust(page)).toContainText(words)
  await expect(page.getByText(/saving/)).toHaveCount(0)
  await choose(page, simple('plain.xlsx'))
  await expect(title(page, 'plain.xlsx')).toBeVisible()
  await expect(page.getByText(/macros/)).toHaveCount(0)
})

test('a very large file says why it has no main results', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, big())
  await expect(trust(page)).toContainText('This file is too large to work out here. You see the results stored in it, and we did not check them.')
  await expect(results(page)).toHaveCount(0)
  await choose(page, bigList())
  await expect(page.getByText('1 sheet with 158 typed numbers and no formulas.')).toBeVisible({ timeout: 60_000 })
  await expect(trust(page)).toContainText('This file has no formulas, so there is nothing to work out again.')
})

test('with no single result, says so and leads to the sheets', async ({ page }) => {
  await open(page, noResult())
  await expect(results(page)).toContainText('No single result stands out in this file.')
  await expect(results(page).getByRole('list')).toHaveCount(0)
  await section(page, 'The sheets').getByRole('button', { name: 'Items' }).click()
  await expect(title(page, 'Items')).toBeFocused()
  await choose(page, noResult(true))
  await results(page).getByRole('button', { name: 'Items' }).click()
  await expect(title(page, 'Items')).toBeFocused()
})

// How the sheets fit together

/** Presses Tab until the wanted control has the focus. */
async function tabTo(page: Page, control: ReturnType<typeof box>) {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    if (await control.evaluate((e) => e === document.activeElement)) return
  }
  throw new Error('Tab does not reach the control')
}

test('the sheets in their lanes, by keyboard alone', async ({ page }) => {
  await open(page, plan())
  await toSheets(page)
  await expect(flow(page).getByRole('heading', { level: 3 })).toHaveText(['Typed in', 'Working out', 'Results', 'Other sheets'])
  // Profit has the most links: it uses Loan, Sales and Costs, and Summary uses it.
  await expect(box(page, 'Profit')).toHaveAttribute('aria-pressed', 'true')
  await expect(box(page, 'Profit')).toContainText('Selected')
  await expect(box(page, 'Sales')).toContainText('It uses this')
  await expect(box(page, 'Summary')).toContainText('Uses it')
  await expect(box(page, 'Assumptions')).toHaveText('Assumptions')
  await expect(box(page, 'Suppliers')).toContainText('Hidden')
  await expect(flow(page)).toContainText('Profit uses Loan, Sales and Costs, and is used by Summary.')

  await tabTo(page, box(page, 'Assumptions'))
  await page.keyboard.press('Enter')
  await expect(box(page, 'Assumptions')).toHaveAttribute('aria-pressed', 'true')
  await expect(box(page, 'Assumptions')).toBeFocused()
  await expect(box(page, 'Profit')).toHaveAttribute('aria-pressed', 'false')
  await expect(flow(page)).toContainText('Assumptions uses no other sheet and is used by Sales, Staff and Costs.')
  await pressBox(box(page, 'Suppliers'))
  await expect(flow(page)).toContainText('Suppliers is not linked to any other sheet.')
  await pressBox(box(page, 'Assumptions'))
  await button(page, 'Open Assumptions').click()
  await expect(title(page, 'Assumptions')).toBeFocused()
  // Back on the map, the same sheet is chosen.
  await page.goBack()
  await expect(box(page, 'Assumptions')).toHaveAttribute('aria-pressed', 'true')
  await openAndReturn(page)
  await expect(box(page, 'Assumptions')).toHaveAttribute('aria-pressed', 'true')
})
async function openAndReturn(page: Page) {
  await inRail(page, 'Costs')
  await expect(title(page, 'Costs')).toBeVisible()
  await toSheets(page)
}

test('sheets that read each other say both, and lanes without sheets are left out', async ({ page }) => {
  await open(
    page,
    book('circle.xlsx', [
      { name: 'One', cells: { A1: n(1), B1: f('Two!A1', 2) } },
      { name: 'Two', cells: { A1: n(2), B1: f('One!A1', 1) } },
    ]),
  )
  await toSheets(page)
  await expect(flow(page).getByRole('heading', { level: 3 })).toHaveText(['Results'])
  await expect(box(page, 'Two')).toContainText('Each uses the other')
  await expect(flow(page)).toContainText('One uses Two, and is used by Two.')
  await expect(rail(page).getByRole('heading')).toHaveText(['Sheets with results'])
})

test('sheets without a link between them are simply listed', async ({ page }) => {
  await open(page, book('apart.xlsx', ['Left', 'Right'].map((name) => ({ name, cells: { A1: n(1) } }))))
  await expect(section(page, 'The sheets')).toContainText('No sheet uses another.')
  await expect(section(page, 'The sheets').getByRole('listitem')).toHaveCount(2)
})

test('a sheet that uses others and one that is used say so, and the page is not called as a sheet', async ({ page }) => {
  await open(page, cafe())
  await expect(page.getByRole('main', { name: 'About this file' })).toBeVisible()
  await toSheets(page)
  await expect(flow(page)).toContainText('Follow the lines from what was typed in to the results. Press a sheet to see what it is linked to.')
  await pressBox(box(page, 'Summary'))
  await expect(flow(page)).toContainText('Summary uses Profit. No other sheet uses it.')
  await expect(rail(page).getByRole('button', { name: 'Summary' })).toHaveCount(1)
  await expect(page.getByText('so a link may be missing here')).toHaveCount(0)
})

const UNSEEN = 'Something in this file picks its cells while it works, so a link may be missing here.'
for (const [name, formula, value] of [['INDIRECT', 'INDIRECT("Old!B1")', 3], ['OFFSET', 'OFFSET(In!B1,0,0)', 5]] as const)
  test(`with ${name} the page says that a link may be missing, and never that nothing uses something`, async ({ page }) => {
    await open(
      page,
      book('looks.xlsx', [
        { name: 'In', cells: { A1: text('Price'), B1: n(5) } },
        { name: 'Old', cells: { A1: text('Old price'), B1: n(3) } },
        { name: 'Out', cells: { A1: text('Double'), B1: f('In!B1*2', 10), A2: text('Found'), B2: f(formula, value) } },
      ], styles),
    )
    const claims = page.getByText(/No other|because no other|uses no other|[Nn]ot linked|No sheet/)
    await expect(results(page)).toContainText(UNSEEN)
    await expect(results(page)).toContainText('These look like the final answers in your file: as far as we can see, almost nothing else is worked out from them.')
    await toSheets(page)
    await expect(flow(page)).toContainText(UNSEEN)
    await box(page, 'Out').click()
    await expect(flow(page)).toContainText('Out uses In. We see no sheet that uses it.')
    await box(page, 'In').click()
    await expect(flow(page)).toContainText('In is used by Out. We see no sheet that it uses.')
    await box(page, 'Old').click()
    await expect(flow(page)).toContainText('We see no link between Old and another sheet.')
    await expect(claims).toHaveCount(0)
    await inRail(page, 'Out')
    await expect(page.getByRole('main')).toContainText('Holds results. We see no sheet that uses them.')
    await expect(claims).toHaveCount(0)
    await inRail(page, 'Old')
    await expect(page.getByRole('main')).toContainText('We see no link to another sheet.')
    await expect(claims).toHaveCount(0)
    // That check is not made here, so it is not among those named.
    await inRail(page, 'Worth checking')
    await expect(page.getByText(/^We look for/)).not.toContainText('not linked')
  })

test('a sheet that a list of choices uses is not called unused', async ({ page }) => {
  const xml = '<sheetData/><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>Choices!$A$1:$A$2</formula1></dataValidation></dataValidations>'
  await open(page, book('choices.xlsx', [{ name: 'In', cells: { A1: n(1) } }, { name: 'Out', cells: { A1: f('In!A1', 1) } }, { name: 'Choices', cells: { A1: n(2) } }, { name: 'Form', xml }], styles))
  await toSheets(page)
  await box(page, 'Choices').click()
  await expect(flow(page)).toContainText('We see no link between Choices and another sheet.')
  // No formula picks its cells here.
  await expect(page.getByText(UNSEEN)).toHaveCount(0)
  await box(page, 'Out').click()
  await expect(flow(page)).toContainText('Out uses In. No other sheet uses it.')
})

test('a sheet whose list of choices uses another is not called unlinked, and neither is the other', async ({ page }) => {
  const order = { name: 'Order', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>Choices!$A$1:$A$2</formula1></dataValidation></dataValidations>' }
  const choices = { name: 'Choices', cells: { A1: n(2) } }
  const claims = page.getByText(/[Nn]ot linked to|No sheet uses|uses no other|No other sheet/)
  // The only link in the file.
  await open(page, book('only.xlsx', [order, choices], styles))
  await expect(page.getByRole('main')).toContainText('We see no sheet that uses another. Press one to open it.')
  await expect(page.getByText(UNSEEN)).toHaveCount(0)
  for (const name of ['Order', 'Choices']) {
    await inRail(page, name)
    await expect(page.getByRole('main')).toContainText('We see no link to another sheet.')
    await expect(claims).toHaveCount(0)
  }
  // Beside sheets that are linked.
  await choose(page, book('beside.xlsx', [{ name: 'In', cells: { A1: n(1) } }, { name: 'Out', cells: { A1: f('In!A1', 1) } }, order, choices], styles))
  await expect(title(page, 'beside.xlsx')).toBeVisible()
  await toSheets(page)
  for (const name of ['Order', 'Choices']) {
    await box(page, name).click()
    await expect(flow(page)).toContainText(`We see no link between ${name} and another sheet.`)
    await expect(claims).toHaveCount(0)
  }
  await inRail(page, 'Worth checking')
  await expect(page.getByText('Nothing found by the checks we run.')).toBeVisible()
})

test('a sheet that others use and whose list of choices uses another is not said to use none', async ({ page }) => {
  const order = { name: 'Order', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>Choices!$A$1:$A$2</formula1></dataValidation></dataValidations>' }
  await open(page, book('used.xlsx', [order, { name: 'Out', cells: { A1: f('Order!A1', 1) } }, { name: 'Choices', cells: { A1: n(2) } }], styles))
  await toSheets(page)
  await box(page, 'Order').click()
  await expect(flow(page)).toContainText('Order is used by Out. We see no sheet that it uses.')
})

test('colours on a sheet that read its own cells do not make the words careful', async ({ page }) => {
  const own = { name: 'Old', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><conditionalFormatting sqref="A1"><cfRule type="expression"><formula>A1&gt;1</formula></cfRule></conditionalFormatting>' }
  await open(page, book('own.xlsx', [{ name: 'In', cells: { A1: n(1) } }, { name: 'Out', cells: { A1: f('In!A1', 1) } }, own], styles))
  await toSheets(page)
  await box(page, 'Old').click()
  await expect(flow(page)).toContainText('Old is not linked to any other sheet.')
})

test('a list of choices that picks its cells makes the page say that a link may be missing', async ({ page }) => {
  const order = { name: 'Order', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>INDIRECT($A$1)</formula1></dataValidation></dataValidations>' }
  await open(page, book('picked.xlsx', [{ name: 'In', cells: { A1: n(1) } }, { name: 'Out', cells: { A1: f('In!A1', 1) } }, order], styles))
  await toSheets(page)
  await expect(flow(page)).toContainText(UNSEEN)
  await box(page, 'Order').click()
  await expect(flow(page)).toContainText('We see no link between Order and another sheet.')
})

test('without formulas, a list that picks its cells is not called a formula', async ({ page }) => {
  const order = { name: 'Order', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>INDIRECT($A$1)</formula1></dataValidation></dataValidations>' }
  await open(page, book('listed.xlsx', [{ name: 'In', cells: { A1: n(1) } }, order], styles))
  await expect(section(page, 'The sheets')).toContainText(UNSEEN)
})

test('spaces at the ends of sheet names do not show, and the sheets still open', async ({ page }) => {
  await open(page, book('spaces.xlsx', [{ name: 'C3a ', cells: { A1: text('Rent'), B1: n(5) } }, { name: 'C3b ', cells: { A1: text('Pay'), B1: n(6) } }, { name: ' Sum ', cells: { A1: text('All'), B1: f("'C3a '!B1+'C3b '!B1", 11), A2: text('Bad'), B2: f('1/0', { error: '#DIV/0!' }) } }], styles))
  const raw = (selector: string) => page.locator(selector).first().evaluate((e) => e.textContent)
  expect(await raw('.todo')).toContain('1 cell on sheet Sum shows')
  await toSheets(page)
  await expect(flow(page)).toBeVisible()
  expect(await raw('.tell p')).toBe('Sum uses C3a and C3b. No other sheet uses it.')
  await inRail(page, 'Results')
  await results(page).getByRole('button', { name: /^All/ }).click()
  await expect(number(page, 'All')).toBeVisible()
  expect(await raw('.now .small')).toBe('Worked out on Sum, cell B1')
  await inRail(page, 'C3a')
  await expect(title(page, 'C3a')).toBeVisible()
  expect(await raw('main h1')).toBe('C3a')
  await expect(page.getByRole('gridcell', { name: 'Rent' })).toBeVisible()
})

// Formats

/** Style 1 is a format this app cannot follow. */
const STYLED: FixtureExtras = {
  rels: rel('rId20', 'styles', 'styles.xml'),
  parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts><numFmt numFmtId="164" formatCode="[&gt;=1000]0,&quot;k&quot;;0"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>` },
}

test('a long number is cut to 10 digits, and a format we cannot follow is named', async ({ page }) => {
  await open(
    page,
    book('numbers.xlsx', [{ name: 'S', cells: { A1: { value: 'Root' }, B1: { formula: 'SQRT(2)', value: Math.SQRT2 }, A2: { value: 'Big' }, B2: { formula: 'B3*1', value: 5000, style: 1 }, A3: { value: 'Base' }, B3: { value: 5000 }, A4: { value: 'Count' }, B4: { formula: '123456789012', value: 123456789012 }, A5: { value: 'Share' }, B5: { formula: '123456789012.345', value: 123456789012.345 } } }], STYLED),
  )
  await expect(button(page, /^Root/)).toContainText('1.414213562')
  await expect(button(page, /^Root/)).not.toContainText('1.4142135623')
  await expect(button(page, /^Root/)).not.toContainText('Shown without')
  await expect(button(page, /^Big/)).toContainText('Shown without its Excel format')
  // Only decimals are shortened, never the whole part.
  for (const name of [/^Count/, /^Share/]) await expect(button(page, name).locator('b')).toHaveText('123456789012')
})

test('a sheet name that looks like HTML appears as text', async ({ page }) => {
  const name = '<img src=x onerror=alert(1)>'
  const dialogs: string[] = []
  page.on('dialog', (d) => {
    dialogs.push(d.message())
    void d.dismiss()
  })
  await open(page, book('html.xlsx', [{ name, cells: { A1: { value: 1 } } }], styles))
  await expect(rail(page).getByText(name)).toBeVisible()
  await inRail(page, name)
  await expect(title(page, name)).toBeVisible()
  await expect(page.locator('img')).toHaveCount(0)
  expect(dialogs).toEqual([])
})

test('going back returns to the same place on the page', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 400 })
  await open(page, cafe())
  await page.evaluate(() => window.scrollBy(0, 90))
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(0)
  await button(page, /^Profit, Year 1/).dispatchEvent('click')
  await expect(number(page, 'Profit, Year 1')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.goBack()
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before)
})
