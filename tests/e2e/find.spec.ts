// Finding anything: sheets, words and numbers, by mouse and by keyboard.
import { expect, test, type Page } from '@playwright/test'
import { big, book, cafe, f, n, noResult, plan, styles, text } from './books'
import { at, button, grid, inRail, number, open, openSheet, panel, selected, sound, title } from './page'

const box = (page: Page) => page.getByRole('searchbox', { name: 'Find anything in this file' })
const hits = (page: Page) => page.getByRole('search').getByRole('listitem')

/** Counts what the page asks to find. */
const count = (page: Page) =>
  page.addInitScript(() => {
    const seen = window as unknown as { finds: string[]; wait?: number }
    seen.finds = []
    window.Worker = class extends Worker {
      override postMessage(message: { ask?: { type: string; text: string } }) {
        if (message.ask?.type !== 'find') return super.postMessage(message)
        seen.finds.push(message.ask.text)
        setTimeout(() => super.postMessage(message), seen.wait ?? 0)
      }
    }
  })
const finds = (page: Page) => page.evaluate(() => (window as unknown as { finds: string[] }).finds)

test('a word finds sheets and cells, and a press opens them', async ({ page }) => {
  await open(page, cafe())
  await box(page).fill('costs')
  await expect(hits(page).first()).toHaveText('CostsSheet')
  await expect(hits(page).filter({ hasText: 'Total costs' }).first()).toHaveText('Total costs6,000,000 · Profit')
  await hits(page).filter({ hasText: 'Total costs' }).first().click()
  await expect(number(page, 'Total costs')).toBeFocused()
  await expect(hits(page)).toHaveCount(0)
  // The page stays as it was, beside the number.
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  // The words are still there for another look.
  await expect(box(page)).toHaveValue('costs')
  await box(page).click()
  await hits(page).first().click()
  await expect(title(page, 'Costs')).toBeFocused()
  await expect(panel(page)).toHaveCount(0)
})

test('a number is found by its first digits, and a text by its words on its sheet', async ({ page }) => {
  await open(page, plan())
  await box(page).fill('4,2')
  await expect(hits(page)).toHaveText(['Supplies4,200,000 · Costs'])
  await box(page).fill('waiting')
  await expect(hits(page).first()).toHaveText('WaitingSuppliers, cell B15')
  await hits(page).first().click()
  await expect(title(page, 'Suppliers')).toBeVisible()
  await expect(selected(page)).toHaveText('Waiting')
  await expect(selected(page)).toBeInViewport()
})

test('the whole of it by keyboard', async ({ page }) => {
  await open(page, cafe())
  // The page listens for keys once it has put the focus here.
  await expect(title(page, 'cafe.xlsx')).toBeFocused()
  await page.keyboard.press('/')
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveValue('')
  await page.keyboard.type('rent')
  await expect(hits(page).first()).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(hits(page).first().getByRole('button')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(hits(page).nth(1).getByRole('button')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(box(page)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await expect(box(page)).toBeFocused()
  await expect(hits(page)).toHaveCount(0)
  await expect(box(page)).toHaveValue('rent')
  // Enter takes the first, also when the answer is not there yet.
  await box(page).fill('pay')
  await page.keyboard.press('Enter')
  await expect(panel(page)).toBeVisible()
  await expect(panel(page)).toContainText('Costs, cell')
  // A slash that belongs to a text stays in it.
  await panel(page).locator('summary').filter({ hasText: 'Add a note' }).click()
  const note = panel(page).getByRole('textbox', { name: 'Your note about this number' })
  await note.fill('')
  await note.press('/')
  await expect(note).toHaveValue('/')
  // From the grid it goes to the search.
  await openSheet(page, 'Costs')
  await grid(page).focus()
  await page.keyboard.press('/')
  await expect(box(page)).toBeFocused()
})

test('it waits until typing stops, and only the newest words count', async ({ page }) => {
  await count(page)
  await open(page, cafe())
  await box(page).pressSequentially('total sales', { delay: 20 })
  await expect(hits(page).first()).toHaveText('Total sales6,480,000 · Profit')
  expect(await finds(page)).toEqual(['total sales'])
  await page.evaluate(() => ((window as unknown as { wait: number }).wait = 700))
  await box(page).fill('rent')
  await expect(page.getByText('Searching')).toBeVisible()
  // The hits of the words before are gone, and Enter waits for the new ones.
  await expect(hits(page)).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(number(page, 'Rent')).toBeVisible()
})

test('it says when nothing matches, when there is more and when only a part was searched', async ({ page }) => {
  await open(page, noResult())
  await box(page).fill('nowhere')
  await expect(page.getByText('Nothing here matches "nowhere". Try one word, or the first digits of a number.')).toBeVisible()
  await expect(page.getByText(/part|first rows/)).toHaveCount(0)
  await box(page).fill('with tax')
  await expect(hits(page)).toHaveCount(8)
  await expect(page.getByText('There are more. Add another word to narrow it down.')).toBeVisible()
  await open(page, big())
  await box(page).fill('person 2900')
  await expect(page.getByText('Nothing found, but only the first rows of each sheet were searched.')).toBeVisible()
  await box(page).fill('person 12')
  await expect(hits(page).first()).toBeVisible()
  await expect(page.getByText('Only the first rows of each sheet were searched.')).toBeVisible()
})

test('it closes when the person goes elsewhere', async ({ page }) => {
  await open(page, cafe())
  await box(page).fill('rent')
  await expect(hits(page).first()).toBeVisible()
  // What the hits do not cover.
  await page.getByRole('heading', { name: 'Can you trust it?' }).click()
  await expect(hits(page)).toHaveCount(0)
  await box(page).focus()
  await expect(hits(page).first()).toBeVisible()
  await inRail(page, 'Worth checking')
  await expect(hits(page)).toHaveCount(0)
})

test('what is found shows what is tried', async ({ page }) => {
  await open(page, cafe())
  await openSheet(page, 'Assumptions')
  await at(page, 2, 2).click()
  await button(page, 'More').click()
  await expect(panel(page).locator('.effects')).toContainText('588,000')
  await box(page).fill('profit year')
  await expect(hits(page).first()).toHaveText('Profit, Year 1was 480,000 588,000 · Summary')
  await button(page, 'Put it back').click()
  await box(page).focus()
  await expect(hits(page).first()).toHaveText('Profit, Year 1480,000 · Summary')
})

for (const width of [1440, 768, 375])
  for (const scheme of ['light', 'dark'] as const)
    test(`finding is sound at ${width} px, ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      const long = 'The yearly cost of everything we buy for the kitchen and the bar in both places'
      await open(page, book('long.xlsx', [{ name: long.slice(0, 31), cells: { A1: text(long), B1: n(123456789), A2: text('Next'), B2: f('B1*2', 246913578) } }], styles))
      await box(page).fill('yearly')
      await expect(hits(page).first()).toBeVisible()
      await sound(page)
      await box(page).fill('x'.repeat(300))
      await expect(page.getByText(/Nothing here matches/)).toBeVisible()
      await sound(page)
    })

const wait = (page: Page, ms: number) => page.evaluate((ms) => ((window as unknown as { wait: number }).wait = ms), ms)

test('a label is not listed below the number it names', async ({ page }) => {
  await open(page, cafe())
  await box(page).fill('rent')
  await expect(hits(page)).toHaveText(['Rent600,000 · Assumptions', 'Rent600,000 · Costs', 'Prices, rent and growthAssumptions, cell A1', 'Price per cupAssumptions, cell A2', 'Cups per yearAssumptions, cell A3'])
})

test('Enter is forgotten when the person goes elsewhere before the answer', async ({ page }) => {
  await count(page)
  await open(page, cafe())
  await wait(page, 600)
  await box(page).fill('rent')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: 'Can you trust it?' }).click()
  await page.waitForTimeout(1000)
  await box(page).click()
  await expect(hits(page).first()).toBeVisible()
  await expect(panel(page)).toHaveCount(0)
})

test('an answer from before a try is not shown again', async ({ page }) => {
  await count(page)
  await open(page, cafe())
  await openSheet(page, 'Assumptions')
  await at(page, 2, 2).click()
  await expect(panel(page).locator('.effects')).toContainText('480,000')
  await box(page).fill('profit year')
  await expect(hits(page).first()).toHaveText('Profit, Year 1480,000 · Summary')
  await page.keyboard.press('Escape')
  await button(page, 'More').click()
  await expect(panel(page).locator('.effects')).toContainText('588,000')
  await wait(page, 800)
  await box(page).focus()
  await box(page).click()
  await expect(page.getByText('Searching')).toBeVisible()
  await expect(hits(page)).toHaveCount(0)
  await expect(hits(page).first()).toHaveText('Profit, Year 1was 480,000 588,000 · Summary')
})

test('during a try the number shown now is found', async ({ page }) => {
  await open(page, cafe())
  await openSheet(page, 'Assumptions')
  await at(page, 2, 2).click()
  await button(page, 'More').click()
  await expect(panel(page).locator('.effects')).toContainText('588,000')
  await box(page).fill('588')
  await expect(hits(page).filter({ hasText: 'Profit, Year 1' })).toContainText('was 480,000 588,000')
})
