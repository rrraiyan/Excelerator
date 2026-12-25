// The map of numbers, the list of what a number moves, the numbers that are watched and the page to try from.
import { expect, test, type Page } from '@playwright/test'
import { big, book, cafe, f, n, noResult, plan, simple, styles, text } from './books'
import { at, button, choose, inRail, number, open, openSheet, panel, pressBox, title } from './page'

const map = (page: Page) => page.getByRole('region', { name: 'The number and what it is linked to' })
/** The boxes on one side of the number in the middle, as they were opened. */
const boxes = (page: Page, side: 'made' | 'moves') => map(page).locator(`li.${side} .box`)
const box = (page: Page, name: string) => map(page).locator('.box').filter({ has: page.locator('.name', { hasText: name }) })
const middle = (page: Page) => map(page).locator('.box.root')
/** Opens or folds what is behind a box. */
const knob = (page: Page, side: 'What it is made of' | 'What it moves', name: string) => map(page).getByRole('button', { name: `${side}: ${name}`, exact: true })
const watching = (page: Page) => page.getByRole('region', { name: 'Numbers you are watching' }).getByRole('listitem')
const effects = (page: Page) => panel(page).locator('.effects li')
const bar = (page: Page) => page.locator('.trying')

test('the map opens branch by branch around one number, and the open number is beside it', async ({ page }) => {
  await open(page, cafe())
  await button(page, /^See what is connected/).click()
  await expect(title(page, 'Map')).toBeVisible()
  await expect(middle(page)).toContainText('Profit, Year 1')
  await expect(middle(page)).toContainText('480,000')
  await expect(boxes(page, 'made')).toHaveText(['Total sales6,480,000Profit', '− Total costs6,000,000Profit'])
  await expect(boxes(page, 'moves')).toHaveCount(0)
  await expect(map(page)).toContainText('No formula uses it, so nothing else moves with it.')
  // One branch opens and the rest stays.
  await knob(page, 'What it is made of', 'Total sales').click()
  await expect(boxes(page, 'made')).toHaveText(['Total sales6,480,000Profit', '− Total costs6,000,000Profit', 'Price per cup120Assumptions', '× Cups per year54,000Assumptions'])
  await expect(knob(page, 'What it is made of', 'Price per cup')).toHaveCount(0)
  // Pressing a box tells about it beside the map, which stays as it is.
  await box(page, 'Price per cup').click()
  await expect(number(page, 'Price per cup')).toBeVisible()
  await expect(middle(page)).toContainText('Profit, Year 1')
  await expect(box(page, 'Price per cup')).toHaveAttribute('aria-current', 'true')
  await page.goBack()
  await expect(number(page, 'Profit, Year 1')).toBeVisible()
  await knob(page, 'What it is made of', 'Total sales').click()
  await expect(boxes(page, 'made')).toHaveCount(2)
  // Another number in the middle has what it moves on its other side.
  await box(page, 'Total sales').click()
  await button(page, 'Start from here').click()
  await expect(middle(page)).toContainText('Total sales')
  await expect(boxes(page, 'moves')).toHaveText(['Profit, Year 1480,000Summary'])
  await page.goBack()
  await expect(middle(page)).toContainText('Profit, Year 1')
})

test('open all and fold all, and the map is as it was left', async ({ page }) => {
  await open(page, cafe())
  await inRail(page, 'Map')
  await button(page, 'Open all').click()
  await expect(box(page, 'Price per cup')).toBeVisible()
  const all = await boxes(page, 'made').count()
  expect(all).toBeGreaterThan(5)
  await button(page, 'Zoom in').click()
  const size = await button(page, /, back to 100%$/).textContent()
  await inRail(page, 'Results')
  await inRail(page, 'Map')
  await expect(boxes(page, 'made')).toHaveCount(all)
  await expect(button(page, /, back to 100%$/)).toHaveText(size!)
  await button(page, 'Fold all').click()
  await expect(boxes(page, 'made')).toHaveCount(0)
  await knob(page, 'What it is made of', 'Profit, Year 1').click()
  await expect(boxes(page, 'made')).toHaveCount(2)
})

test('the map is dragged with the mouse and zoomed with its wheel, and a drag presses nothing', async ({ page }) => {
  await open(page, cafe())
  await inRail(page, 'Map')
  await expect(boxes(page, 'made')).toHaveCount(2)
  const place = async () => (await box(page, 'Total sales').boundingBox())!
  const before = await place()
  const [x, y] = [before.x + before.width / 2, before.y + before.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 60, y + 40, { steps: 5 })
  await page.mouse.up()
  // A pressed button is a little smaller for a moment.
  await expect.poll(async () => Math.round((await place()).x - before.x)).toBe(-60)
  const after = await place()
  expect(Math.round(after.y - before.y)).toBe(40)
  await expect(number(page, 'Profit, Year 1')).toBeVisible()
  // The point under the mouse stays where it is.
  const ground = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, -100)
  await expect.poll(async () => (await place()).width).toBeGreaterThan(after.width * 1.1)
  const larger = await place()
  expect(Math.abs(larger.x + larger.width / 2 - (after.x + after.width / 2))).toBeLessThan(2)
  expect(await page.evaluate(() => window.scrollY)).toBe(ground)
  // A press still presses.
  await box(page, 'Total sales').click()
  await expect(number(page, 'Total sales')).toBeVisible()
})

test('the arrow keys go from box to box and open them', async ({ page }) => {
  await open(page, cafe())
  await inRail(page, 'Map')
  await middle(page).focus()
  await page.keyboard.press('ArrowRight')
  await expect(box(page, 'Total sales')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(boxes(page, 'made')).toHaveCount(4)
  await page.keyboard.press('ArrowRight')
  await expect(box(page, 'Price per cup')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(number(page, 'Price per cup')).toBeVisible()
  await expect(box(page, 'Price per cup')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(box(page, 'Total sales')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(box(page, 'Total costs')).toBeFocused()
})

test('finding and filtering look through every branch, and leave what was opened as it was', async ({ page }) => {
  await open(page, cafe())
  await inRail(page, 'Map')
  await expect(boxes(page, 'made')).toHaveCount(2)
  await map(page).getByRole('searchbox').fill('price')
  await expect(map(page).locator('.hit')).toHaveText([/^Price per cup/])
  await expect(map(page).getByRole('status')).toContainText(/^1 of \d+ boxes$/)
  await map(page).getByRole('searchbox').fill('nothing like this')
  await expect(map(page).getByRole('status')).toHaveText('Nothing on this map matches')
  await map(page).getByRole('searchbox').fill('')
  await map(page).getByLabel('Show').selectOption({ label: 'Typed in' })
  await expect(map(page).locator('.hit.typed-in').first()).toBeVisible()
  await expect(map(page).locator('.hit:not(.typed-in)')).toHaveCount(0)
  await map(page).getByLabel('Sheet').selectOption({ label: 'Costs' })
  await expect(map(page).locator('.hit').first()).toBeVisible()
  await button(page, 'Clear').click()
  await expect(boxes(page, 'made')).toHaveCount(2)
  await expect(map(page).locator('.hit')).toHaveCount(0)
})

test('changed numbers light up on the map and in the list of all that moves', async ({ page }) => {
  await open(page, cafe())
  await openSheet(page, 'Assumptions')
  await at(page, 2, 2).click()
  await expect(number(page, 'Price per cup')).toBeVisible()
  await button(page, 'What it moves').click()
  await expect(panel(page).getByText('It can move 2 numbers')).toBeVisible()
  await expect(panel(page).locator('.lit')).toHaveCount(0)
  await button(page, 'More').click()
  await expect(panel(page).getByText('2 numbers moved in all.')).toBeVisible()
  await expect(panel(page).locator('.lit')).toHaveText(['Total saleswas 6,480,000 6,588,000', 'Profit, Year 1was 480,000 588,000'])
  await button(page, 'See it on the map').click()
  await expect(middle(page)).toContainText('Price per cup')
  await expect(map(page)).toContainText('Someone typed this number. It starts here.')
  await expect(boxes(page, 'moves').first()).toHaveClass(/lit/)
  await knob(page, 'What it moves', 'Total sales').click()
  await expect(box(page, 'Profit, Year 1')).toHaveClass(/lit/)
  await expect(box(page, 'Profit, Year 1')).toContainText('was 480,000 588,000')
  await button(page, 'Put it back').click()
  await expect(map(page).locator('.lit')).toHaveCount(0)
  // Another number begins with what it is made of.
  await box(page, 'Total sales').click()
  await expect(button(page, /^What it.s made of$/)).toHaveAttribute('aria-pressed', 'true')
})

/** Twelve months from one price, and more parts than a column holds. */
const months = () =>
  book('months.xlsx', [
    {
      name: 'Year',
      cells: {
        A1: text('Price'), B1: n(2),
        ...Object.fromEntries([...'BCDEFGHIJKLM'].flatMap((c, i) => [[`${c}3`, text(`M${i + 1}`)], [`${c}4`, n(i + 1)], [`${c}5`, f(`${c}4*$B$1`, 2 * (i + 1))]])),
        A4: text('Cups'), A5: text('Sales'),
        A7: text('Sales of the year'), B7: f('SUM(B5:M5)', 156),
        A8: text('Mixed'), B8: f('B1+B4+C4+D4+E4+F4+G4+H4', 30),
      },
    },
  ], styles)

test('alike cells are one box, and what does not fit is counted until it is opened', async ({ page }) => {
  await open(page, months())
  await openSheet(page, 'Year')
  await at(page, 1, 2).click()
  await button(page, 'See it on the map').click()
  await expect(boxes(page, 'moves')).toHaveText(['Sales, M1 to M1212 cells', 'Mixed, M130'])
  await knob(page, 'What it moves', 'Sales, M1 to M12').click()
  await expect(boxes(page, 'moves')).toHaveCount(2 + 8 + 1)
  await expect(boxes(page, 'moves').last()).toHaveText('4 more')
  // A search looks behind it too.
  await page.getByRole('searchbox', { name: 'Find on the map' }).fill('m12')
  await expect(map(page).locator('.hit')).toHaveCount(2)
  await button(page, 'Clear').click()
  await expect(page.getByRole('searchbox', { name: 'Find on the map' })).toBeFocused()
  await expect(boxes(page, 'moves')).toHaveCount(2 + 8 + 1)
  await pressBox(boxes(page, 'moves').last())
  await expect(boxes(page, 'moves')).toHaveCount(2 + 12)
  // The keyboard goes on from the first that was behind it.
  await expect(box(page, 'Sales, M9').last()).toBeFocused()
  await pressBox(box(page, 'Sales, M12').last())
  await expect(number(page, 'Sales, M12')).toBeVisible()
  // A block of cells has no number of its own, also in the middle.
  await pressBox(boxes(page, 'moves').first())
  await button(page, 'Start from here').click()
  await expect(middle(page)).toContainText('Cells B5:M5')
  await expect(boxes(page, 'made').first()).toBeVisible()
  // Its own cells are not said to be what it moves.
  await expect(boxes(page, 'moves')).toHaveCount(0)
  await expect(map(page)).toContainText('To see what one of these cells moves')
})

test('the box that was pressed stays where it is when its branch is folded, and stays folded', async ({ page }) => {
  await open(page, cafe())
  await button(page, /^Profit, Year 1/).first().click()
  await button(page, 'See it on the map').click()
  await knob(page, 'What it is made of', 'Total sales').click()
  await box(page, 'Price per cup').click()
  await expect(number(page, 'Price per cup')).toBeVisible()
  const place = async () => (await box(page, 'Total sales').boundingBox())!
  const before = await place()
  await knob(page, 'What it is made of', 'Total sales').click()
  await expect(box(page, 'Price per cup')).toHaveCount(0)
  await expect.poll(async () => Math.abs((await place()).y - before.y)).toBeLessThan(2)
  // Another branch is opened, and this one is still folded.
  await knob(page, 'What it is made of', 'Total costs').click()
  await expect(boxes(page, 'made').nth(2)).toBeVisible()
  await expect(box(page, 'Price per cup')).toHaveCount(0)
})

test('a number can be watched, stays in view on every page and is still there after a reload', async ({ page }) => {
  await open(page, cafe())
  await openSheet(page, 'Profit')
  await at(page, 2, 2).click()
  const watch = panel(page).getByRole('button', { name: 'Watch' })
  await expect(watch).toHaveAttribute('aria-pressed', 'false')
  await watch.click()
  await expect(watch).toHaveAttribute('aria-pressed', 'true')
  await inRail(page, 'Try a number')
  await expect(watching(page)).toHaveText(['Profit, Year 1480,000', 'Total sales6,480,000'])
  await button(page, /^Price per cup/).click()
  await button(page, 'More').click()
  await expect(effects(page)).toHaveText(['Profit, Year 1was 480,000 588,000', 'Total saleswas 6,480,000 6,588,000'])
  await inRail(page, 'Worth checking')
  await expect(bar(page).getByRole('listitem')).toHaveText(['Profit, Year 1was 480,000 588,000', 'Total saleswas 6,480,000 6,588,000'])
  await bar(page).getByRole('button', { name: /^Total sales/ }).click()
  await expect(number(page, 'Total sales')).toBeVisible()
  await inRail(page, 'Results')
  await expect(page.getByRole('region', { name: 'Results' })).toContainText('You are also watching')
  await open(page, cafe())
  await inRail(page, 'Try a number')
  await expect(watching(page)).toHaveCount(2)
  await button(page, 'Stop watching Total sales').click()
  // The button is gone, and the keyboard goes on from the heading.
  await expect(page.getByRole('region', { name: 'Numbers you are watching' }).locator('summary')).toBeFocused()
  await button(page, 'Stop watching Profit, Year 1').click()
  await expect(watching(page)).toHaveCount(0)
  await expect(page.getByText('You are not watching any number now.')).toBeVisible()
  // With none watched, the nearest that move are named as such.
  await button(page, /^Price per cup/).click()
  await expect(panel(page)).toContainText('You are not watching any number. The nearest that move with this one:')
  await expect(effects(page)).toHaveText(['Profit, Year 1480,000'])
})

test('a watched number that does not move is named, and where none moves the nearest that do are shown', async ({ page }) => {
  await open(page, cafe())
  await openSheet(page, 'Costs')
  await at(page, 2, 2).click()
  await panel(page).getByRole('button', { name: 'Watch' }).click()
  await openSheet(page, 'Assumptions')
  await at(page, 2, 2).click()
  await expect(panel(page)).toContainText('Rent does not move with it.')
  await inRail(page, 'Try a number')
  await button(page, 'Stop watching Profit, Year 1').click()
  await button(page, /^Price per cup/).click()
  await expect(panel(page)).toContainText('None of the numbers you are watching moves with this one. The nearest that do:')
  await expect(effects(page)).toHaveText(['Profit, Year 1480,000'])
})

test('the numbers to try are typed ones that move a result', async ({ page }) => {
  await open(page, plan())
  await button(page, /^Try a number\s*Change/).click()
  await expect(title(page, 'Try a number')).toBeVisible()
  const list = page.getByRole('region', { name: 'Numbers to try' }).getByRole('listitem')
  await expect(list).toHaveCount(5)
  await expect(list.filter({ hasText: 'Loan repayment' })).toHaveText('Loan repaymentLoan. Can move 3 numbers68,000')
  // Prices on a list that nothing uses are not among them.
  await expect(list.filter({ hasText: 'Supplier' })).toHaveCount(0)
})

test('files where nothing can be tried or mapped say so', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, simple('typed.xlsx'))
  await inRail(page, 'Try a number')
  await expect(page.getByRole('main')).toContainText('This file has no formulas, so changing a number would move nothing else.')
  await inRail(page, 'Map')
  await expect(page.getByRole('main')).toContainText('This file has no formulas, so no number in it is made of others.')
  await choose(page, noResult())
  await expect(title(page, 'list.xlsx')).toBeVisible()
  await inRail(page, 'Map')
  await expect(page.getByRole('main')).toContainText('Search above, or open a sheet and press the number there.')
  await choose(page, big())
  await expect(page.getByText('This file is too large to work out here.')).toBeVisible({ timeout: 60_000 })
  await inRail(page, 'Try a number')
  await expect(page.getByRole('region', { name: 'Numbers to try' })).toHaveCount(0)
  // What a number is made of is known in such a file, and what it moves is not.
  await openSheet(page, 'People')
  await at(page, 2, 4).click()
  await expect(panel(page).getByRole('button', { name: 'Watch' })).toHaveCount(0)
  await button(page, 'What it moves').click()
  await expect(panel(page)).toContainText('This file is too large to list every number that uses this one.')
  await button(page, 'See it on the map').click()
  await expect(boxes(page, 'made')).toHaveCount(1)
  await expect(map(page)).toContainText('This file is too large to list every number that uses this one.')
})

test('with a formula that picks its cells, the map does not say that nothing uses a number', async ({ page }) => {
  await open(page, book('looks.xlsx', [{ name: 'S', cells: { A1: text('Price'), B1: n(5), A2: text('Old'), B2: n(3), A4: text('Found'), B4: f('INDIRECT("B1")', 5) } }], styles))
  await openSheet(page, 'S')
  await at(page, 4, 2).click()
  await button(page, 'See it on the map').click()
  await expect(map(page)).toContainText('We see no formula that uses it, but a link may be missing here.')
  await expect(map(page)).toContainText('so a link may be missing here')
})
