// Names, notes and what else is kept on this device.
import { expect, test, type Page } from '@playwright/test'
import { book, cafe, n, pattern, plan, styles, text } from './books'
import { at, button, choose, fold, goTo, inRail, number, open, openSheet, panel, title } from './page'

const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Name of this number' })
const noteBox = (page: Page) => page.getByRole('textbox', { name: 'Your note about this sheet' })
const forget = (page: Page) => button(page, 'Delete everything saved on this device')
const result = (page: Page, name: string) => page.getByRole('region', { name: 'Results' }).getByRole('button', { name: new RegExp(`^${name}`) })
const formula = (page: Page) => fold(page, 'The Excel formula')

async function rename(page: Page, name: string) {
  if (!(await nameBox(page).isVisible())) await fold(page, 'Is the name wrong?').click()
  await nameBox(page).fill(name)
  await button(page, 'Save this name').click()
  await expect(number(page, name)).toBeVisible()
}
/** Opens the sheet with its note. A note that is there already is unfolded. */
async function openNote(page: Page, sheet: string) {
  await openSheet(page, sheet)
  if (!(await noteBox(page).isVisible())) await fold(page, 'Add a note').click()
}
/** To the summary, and the fold at its end. */
async function openKept(page: Page) {
  await inRail(page, 'Results')
  await fold(page, 'What is kept on this device').click()
}

test('a corrected name shows everywhere, and survives a reload with the note', async ({ page }) => {
  const file = pattern()
  await open(page, file)
  await openSheet(page, 'S')
  await at(page, 9, 2).click()
  await rename(page, 'September sales')
  await expect(panel(page)).toContainText('This is your name for the cell.')
  await goTo(page, 'B20')
  await at(page, 20, 2).click()
  await rename(page, 'Year total')
  await inRail(page, 'Worth checking')
  await expect(page.getByText(/September sales on sheet S is a typed number/)).toBeVisible()
  await inRail(page, 'Results')
  await expect(result(page, 'Year total')).toBeVisible()
  await openNote(page, 'S')
  await noteBox(page).fill('Ask Ann about September')
  await noteBox(page).blur()
  await expect(page.getByText('Saved on this device')).toBeVisible()

  await page.reload()
  await choose(page, file)
  await expect(result(page, 'Year total')).toBeVisible()
  await expect(page.getByText(/September sales on sheet S is a typed number/)).toBeVisible()
  await openSheet(page, 'S')
  await expect(noteBox(page)).toHaveValue('Ask Ann about September')

  await inRail(page, 'Results')
  await result(page, 'Year total').click()
  await fold(page, 'Is the name wrong?').click()
  await button(page, 'Use the name from the file').click()
  await expect(number(page, 'Sum, Total')).toBeVisible()
  await expect(panel(page)).toContainText('We take names from the text next to the cell.')
})

test('a corrected name shows in the lines, the path and the sentence', async ({ page }) => {
  await open(page, cafe())
  await result(page, 'Profit, Year 1').click()
  await panel(page).getByRole('button', { name: /^Total sales/ }).click()
  await rename(page, 'Takings')
  await panel(page).getByRole('button', { name: /Price per cup/ }).click()
  await expect(panel(page).getByRole('list', { name: 'How you got here' })).toContainText('Takings')
  await button(page, 'Back').click()
  await button(page, 'Back').click()
  await expect(panel(page).getByRole('button', { name: /^Takings/ })).toBeVisible()
  await formula(page).click()
  await expect(page.getByText('Works out Takings on sheet Profit minus Total costs on sheet Profit.')).toBeVisible()
})

test('a number can have a note of its own', async ({ page }) => {
  const file = cafe()
  await open(page, file)
  const box = page.getByRole('textbox', { name: 'Your note about this number' })
  await result(page, 'Profit, Year 1').click()
  await fold(page, 'Add a note').click()
  await box.fill('Too good to be true')
  // Leaving in the middle of the pause still saves.
  await panel(page).getByRole('button', { name: /^Total sales/ }).click()
  await expect(box).toBeHidden()
  await page.reload()
  await choose(page, file)
  await result(page, 'Profit, Year 1').click()
  await expect(fold(page, 'Your note')).toBeVisible()
  await expect(box).toHaveValue('Too good to be true')
})

test('notes and names kept by earlier versions still show', async ({ page }) => {
  const file = cafe()
  await open(page, file)
  await openNote(page, 'Costs')
  await noteBox(page).fill('x')
  await noteBox(page).blur()
  await expect(page.getByText('Saved on this device')).toBeVisible()
  // As they were written before there were ticks.
  await page.evaluate(() => localStorage.setItem(localStorage.key(0)!, JSON.stringify({ notes: { Costs: 'old note' }, names: { '["Summary",2,2]': 'Old name' } })))
  await page.reload()
  await choose(page, file)
  await expect(result(page, 'Old name')).toBeVisible()
  await openSheet(page, 'Costs')
  await expect(noteBox(page)).toHaveValue('old note')
})

test('notes and names of one file never show for another, and everything can be deleted', async ({ page }) => {
  await page.goto('/')
  await expect(fold(page, 'What is kept on this device')).toHaveCount(0)
  await choose(page, cafe())
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await expect(fold(page, 'What is kept on this device')).toHaveCount(0)
  await openNote(page, 'Summary')
  await noteBox(page).fill('for the café')
  // Leaving in the middle of the pause still saves.
  await openKept(page)
  await expect(forget(page)).toBeVisible()
  await expect(page.getByText('Your notes, the names you corrected and what you ticked off are kept in this browser, with the sheet and cell they belong to. They are for the version of the file you had open. After a file is saved again in Excel, it starts without them. Nothing else from your files is kept.')).toBeVisible()

  // The same sheet names in another file.
  await choose(page, book('other.xlsx', [{ name: 'Summary', cells: { A1: text('Else'), A2: text('Profit, Year 1'), B2: n(1) } }], styles))
  await expect(title(page, 'other.xlsx')).toBeVisible()
  await openNote(page, 'Summary')
  await expect(noteBox(page)).toHaveValue('')

  await page.goto('/')
  await expect(fold(page, 'What is kept on this device')).toBeVisible()
  await choose(page, cafe())
  await result(page, 'Profit, Year 1').click()
  await rename(page, 'What is left')
  await openKept(page)
  await forget(page).click()
  await expect(page.getByText('Delete all notes, corrected names and ticks, for every workbook?')).toBeVisible()
  await button(page, 'Keep').click()
  await expect(result(page, 'What is left')).toBeVisible()
  await forget(page).click()
  await button(page, 'Delete').click()
  await expect(page.getByText('Deleted.')).toBeVisible()
  await expect(result(page, 'Profit, Year 1')).toBeVisible()
  await expect(forget(page)).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  await openNote(page, 'Summary')
  await expect(noteBox(page)).toHaveValue('')
})

test('deleting takes the ticks away too', async ({ page }) => {
  await open(page, plan())
  await inRail(page, 'Worth checking')
  await button(page, 'I have looked at this').first().click()
  await openKept(page)
  await forget(page).click()
  await button(page, 'Delete').click()
  await expect(page.getByText('Deleted.')).toBeVisible()
  await expect(page.getByText('3 things still worth checking')).toBeVisible()
})

test('when storage fails, the text stays and the page says it was not saved', async ({ page }) => {
  await page.addInitScript(() => {
    for (const method of ['getItem', 'setItem', 'removeItem', 'key'] as const)
      Storage.prototype[method] = () => {
        throw new DOMException('no', 'SecurityError')
      }
  })
  await open(page, cafe())
  await openNote(page, 'Costs')
  await noteBox(page).fill('kept here')
  await noteBox(page).blur()
  await expect(page.getByText('Could not be saved on this device.')).toBeVisible()
  await expect(noteBox(page)).toHaveValue('kept here')
  await inRail(page, 'Results')
  await openSheet(page, 'Costs')
  await expect(noteBox(page)).toHaveValue('kept here')
  await expect(page.getByText('Could not be saved on this device.')).toBeVisible()
  await expect(page.getByText(/^Saved on this device/)).toHaveCount(0)
  await inRail(page, 'Results')
  await result(page, 'Profit, Year 1').click()
  await rename(page, 'Still works')
  await expect(panel(page).getByText('Could not be saved on this device.')).toBeVisible()
})

test('a new name is announced, and the focus stays where it was', async ({ page }) => {
  await open(page, cafe())
  await result(page, 'Profit, Year 1').click()
  await rename(page, 'What is left')
  await expect(button(page, 'Save this name')).toBeFocused()
  await expect(panel(page).getByRole('status').filter({ hasText: 'Name now: What is left' })).toHaveCount(1)
  await button(page, 'Use the name from the file').click()
  await expect(panel(page).getByRole('status').filter({ hasText: 'Name now: Profit, Year 1' })).toHaveCount(1)
  // The button is gone, so the focus goes to the name.
  await expect(nameBox(page)).toBeFocused()

  await rename(page, 'Kept')
  await openKept(page)
  await forget(page).click()
  await button(page, 'Keep').click()
  await expect(forget(page)).toBeFocused()
  await forget(page).click()
  await button(page, 'Delete').click()
  await expect(page.getByText('Deleted.')).toBeFocused()
})

test('when nothing could be deleted, the page says so and keeps the names', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.removeItem = () => {
      throw new DOMException('no', 'SecurityError')
    }
  })
  await open(page, cafe())
  await result(page, 'Profit, Year 1').click()
  await rename(page, 'Stays')
  await openKept(page)
  await forget(page).click()
  await button(page, 'Delete').click()
  await expect(page.getByText('Could not be deleted.')).toBeFocused()
  await expect(page.getByText('Deleted.', { exact: true })).toHaveCount(0)
  await expect(result(page, 'Stays')).toBeVisible()
})

test('what another tab saves shows here, and a note being typed keeps its text', async ({ page, context }) => {
  const file = cafe()
  await page.clock.install()
  await open(page, file)
  const other = await context.newPage()
  await open(other, file)

  await result(other, 'Profit, Year 1').click()
  await rename(other, 'From the other tab')
  await expect(result(page, 'From the other tab')).toBeVisible()
  await openNote(page, 'Summary')
  await openNote(other, 'Summary')
  await noteBox(other).fill('written there')
  await noteBox(other).blur()
  await expect(noteBox(page)).toHaveValue('written there')

  // A box with the focus but nothing waiting to be saved takes the newer text.
  await noteBox(page).focus()
  await noteBox(other).fill('newer there')
  await noteBox(other).blur()
  await expect(noteBox(page)).toHaveValue('newer there')

  // Time stands still here, so this text is still waiting when the other arrives.
  await page.clock.pauseAt(Date.now() + 60_000)
  await noteBox(page).fill('typing here')
  await noteBox(other).fill('again there')
  await noteBox(other).blur()
  await expect(other.getByText('Saved on this device')).toBeVisible()
  await page.waitForTimeout(100)
  await expect(noteBox(page)).toHaveValue('typing here')
})

test('a note says that it belongs to this version of the file, and so does what is kept', async ({ page }) => {
  const file = cafe()
  await open(page, file)
  await openNote(page, 'Costs')
  const words = page.getByText('Saved on this device, for this version of the file. After the file is saved again in Excel, it starts without notes.', { exact: true })
  await expect(words).toHaveCount(0)
  await noteBox(page).fill('Ask Ann')
  await noteBox(page).blur()
  await expect(words).toBeVisible()
  // Not while the note is being written, as that is not saved yet.
  await noteBox(page).pressSequentially(' about pay')
  await expect(words).toHaveCount(0)
  await expect(words).toBeVisible()
  await page.reload()
  await choose(page, file)
  await openSheet(page, 'Costs')
  await expect(words).toBeVisible()
  await openKept(page)
  await expect(page.getByText('They are for the version of the file you had open. After a file is saved again in Excel, it starts without them.')).toBeVisible()
})

test('a new name shows at once in the tour and beside Trying, also after everything is deleted', async ({ page }) => {
  await open(page, cafe())
  const tour = page.getByRole('region', { name: 'Tour', exact: true })
  const bar = page.locator('.trying')
  await result(page, 'Profit, Year 1').click()
  await rename(page, 'What is left')
  await button(page, 'Close').click()
  await button(page, 'Show me around').click()
  await expect(tour).toContainText('Press What is left.')
  await openSheet(page, 'Assumptions')
  await at(page, 2, 2).click()
  await rename(page, 'Cup price')
  await inRail(page, 'Results')
  await expect(tour).toContainText('such as Cup price')
  await openKept(page)
  await forget(page).click()
  await button(page, 'Delete').click()
  await expect(tour).toContainText('such as Price per cup')

  await openSheet(page, 'Assumptions')
  await at(page, 2, 2).click()
  await rename(page, 'Cup price')
  await button(page, 'More').click()
  await openSheet(page, 'Costs')
  await at(page, 4, 2).click()
  await button(page, 'More').click()
  await inRail(page, 'Results')
  await expect(bar).toContainText('Trying: Cup price 122 and Supplies')
  await openKept(page)
  await forget(page).click()
  await button(page, 'Delete').click()
  await expect(bar).toContainText('Trying: Price per cup 122 and Supplies')
  await expect(page.getByText(/What is left|Cup price/)).toHaveCount(0)
})
