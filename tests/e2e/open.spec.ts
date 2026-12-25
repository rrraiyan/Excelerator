// The first page, opening a file and what can go wrong with it.
import { expect, test, type Page } from '@playwright/test'
import { simple, upload } from './books'
import { button, choose, drop, open, openSheet, at, rail, sound, title } from './page'

/** Keeps the first worker's message back, so that its file is still loading when the test goes on. */
const holdFirstFile = (page: Page) =>
  page.addInitScript(() => {
    let held = 1
    window.Worker = class extends Worker {
      override postMessage(message: unknown) {
        if (!held) return super.postMessage(message)
        held--
        setTimeout(() => super.postMessage(message), 1500)
      }
    }
  })

const compound = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const REFUSED = [
  { file: upload('text.xlsx', 'hello'), message: 'This is not an Excel workbook.', next: 'Choose a file that ends in .xlsx or .xlsm.' },
  { file: upload('old.xlsx', Uint8Array.from(compound)), message: 'This workbook is in an older or binary Excel format (.xls or .xlsb).', next: 'choose Save As' },
  { file: upload('damaged.xlsx', 'PK\x03\x04 cut off'), message: 'This file is damaged or incomplete', next: 'get a fresh copy' },
  { file: upload('locked.xlsx', Buffer.concat([Buffer.from(compound), Buffer.from('EncryptedPackage', 'utf16le')])), message: 'This workbook is locked with a password.', next: 'Encrypt with Password' },
]

test('the start says what the app does and that the file stays here', async ({ page }) => {
  await page.goto('/')
  await expect(title(page, 'Understand any Excel file')).toBeVisible()
  await expect(page.getByText('Open a workbook someone else built. See where every number comes from, and what to question before you rely on it.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Drop an Excel file here' })).toBeVisible()
  await expect(page.getByText('It stays on this device. Nothing is uploaded.')).toBeVisible()
  await expect(page.getByLabel('Choose a file')).toBeVisible()
  await expect(page.getByLabel('Choose a file')).toHaveAttribute('accept', '.xlsx,.xlsm')
})

test('each refused file gets a message, a next step and the file input again', async ({ page }) => {
  await page.goto('/')
  for (const { file, message, next } of REFUSED) {
    await choose(page, file)
    await expect(page.getByRole('status')).toContainText(message)
    await expect(page.getByRole('status')).toContainText(next)
    await expect(page.getByLabel('Choose a file')).toBeVisible()
  }
})

test('a file dropped while another loads ends it, and only the second is shown', async ({ page }) => {
  await holdFirstFile(page)
  await page.goto('/')
  await choose(page, simple('first.xlsx'))
  await expect(page.getByRole('status')).toContainText('first.xlsx')
  await expect(page.getByRole('status')).toContainText('Reading the file')
  await expect(page.getByRole('progressbar')).toBeVisible()
  await drop(page, simple('second.xlsx'))
  await expect(title(page, 'second.xlsx')).toBeVisible()
  await page.waitForTimeout(2000)
  await expect(title(page, 'second.xlsx')).toBeVisible()
  await expect(page.getByText('first.xlsx')).toHaveCount(0)
})

test('Cancel returns to the start, and the cancelled file never appears', async ({ page }) => {
  await holdFirstFile(page)
  await page.goto('/')
  await choose(page, simple('first.xlsx'))
  await button(page, 'Cancel').click()
  await expect(title(page, 'Understand any Excel file')).toBeVisible()
  await page.waitForTimeout(2000)
  await expect(title(page, 'Understand any Excel file')).toBeVisible()
  await expect(page.getByText('first.xlsx')).toHaveCount(0)
  // The same file can be chosen again.
  await choose(page, simple('first.xlsx'))
  await expect(title(page, 'first.xlsx')).toBeVisible()
})

test('another file can be opened from the rail', async ({ page }) => {
  await open(page, simple('first.xlsx'))
  await expect(rail(page).getByText('Your file stays on this device.')).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await button(page, 'Open another file').click()
  await (await chooser).setFiles(simple('other.xlsx'))
  await expect(title(page, 'other.xlsx')).toBeVisible()
  await expect(page.getByText('first.xlsx')).toHaveCount(0)
})

test('a file that cannot be read says what to try', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      override postMessage() {
        setTimeout(() => this.onerror!(new ErrorEvent('error')))
      }
    }
  })
  await page.goto('/')
  await choose(page, simple('a.xlsx'))
  await expect(page.getByRole('status')).toContainText('Could not read this file')
  await expect(page.getByRole('status')).toContainText('Load this page again and try once more. If it keeps happening, close other tabs and programs first, because large files need memory.')
})

test('the focus moves to the new heading after opening, a refusal and Cancel', async ({ page }) => {
  await holdFirstFile(page)
  await page.goto('/')
  await choose(page, simple('slow.xlsx'))
  await button(page, 'Cancel').click()
  await expect(title(page, 'Understand any Excel file')).toBeFocused()
  await choose(page, simple('a.xlsx'))
  await expect(title(page, 'a.xlsx')).toBeFocused()
  await choose(page, upload('text.xlsx', 'hello'))
  await expect(title(page, 'Understand any Excel file')).toBeFocused()
})

// The first page and the café example

const START = 'Understand any Excel file'
const demo = (page: Page) => page.getByRole('region', { name: 'Try it now' })
const EXAMPLE = 'Riverside Café plan 2027.xlsx'

test('the number on the first page can be followed to one that someone typed, and back', async ({ page }) => {
  await page.goto('/')
  await expect(demo(page).getByRole('heading', { name: 'Profit for the year' })).toBeVisible()
  await expect(demo(page).locator('.now')).toContainText('49,032.19')
  await expect(demo(page)).toContainText('This is one number from a café plan. Press a line to see where it comes from.')
  await demo(page).getByRole('button', { name: /Sales for the year/ }).press('Enter')
  await expect(demo(page).getByRole('heading', { name: 'Sales, Year' })).toBeFocused()
  await expect(demo(page).locator('.now')).toContainText('Copied to Year summary, cell B5')
  await demo(page).getByRole('button', { name: /Sales, Jan/ }).click()
  await demo(page).getByRole('button', { name: /Coffee, Jan/ }).click()
  await demo(page).getByRole('button', { name: /Customers a day, Jan/ }).click()
  await expect(demo(page)).toContainText('You reached a number someone typed. That is where every result starts.')
  await expect(demo(page).locator('.now')).toContainText('Typed on Customers, cell B4')
  // Any step of the way is one press away.
  await demo(page).getByRole('list', { name: 'How you got here' }).getByRole('button').nth(1).click()
  await expect(demo(page).getByRole('heading', { name: 'Sales, Year' })).toBeFocused()
  await demo(page).getByRole('button', { name: /Sales, Dec/ }).click()
  await demo(page).getByRole('button', { name: /Tea, Dec/ }).click()
  await demo(page).getByRole('button', { name: /Days open, Dec/ }).click()
  await button(page, 'Start again').click()
  await expect(demo(page).getByRole('heading', { name: 'Profit for the year' })).toBeFocused()
})

test('the café example opens like any file, and nothing is asked of another address', async ({ page, baseURL }) => {
  const asked: string[] = []
  page.on('request', (request) => asked.push(request.url()))
  await page.goto('/')
  await button(page, 'Open the café example').click()
  await expect(title(page, EXAMPLE)).toBeFocused()
  await expect(page.getByText(/^We worked out all \d+ formulas again and got the same answers as Excel\.$/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Results' }).getByRole('listitem').first()).toContainText('Profit for the year49,032.19')
  expect(asked.filter((url) => url.endsWith('.xlsx'))).toEqual([`${baseURL}/cafe.xlsx`])
  expect(asked.filter((url) => !url.startsWith(`${baseURL}/`) && !url.startsWith('blob:') && !url.startsWith('data:'))).toEqual([])
  await openSheet(page, 'Loan')
  await expect(at(page, 5, 2)).toHaveText('6.5%')
})

test('an example that cannot be fetched says so, and a file can still be opened', async ({ page }) => {
  await page.route('**/cafe.xlsx', (route) => route.abort())
  await page.goto('/')
  await button(page, 'Open the café example').click()
  await expect(page.getByRole('status')).toContainText('The example could not be opened.')
  await expect(page.getByRole('status')).toContainText('You can still open a file of your own.')
  await expect(title(page, START)).toBeFocused()
  await page.unroute('**/cafe.xlsx')
  await page.route('**/cafe.xlsx', (route) => route.fulfill({ status: 404 }))
  await button(page, 'Open the café example').click()
  await expect(page.getByRole('status')).toContainText('The example could not be opened.')
  await choose(page, simple('own.xlsx'))
  await expect(title(page, 'own.xlsx')).toBeVisible()
})

test('a file of your own, or Cancel, wins over an example that is still on its way', async ({ page }) => {
  await page.route('**/cafe.xlsx', async (route) => {
    await new Promise((done) => setTimeout(done, 700))
    await route.continue()
  })
  await page.goto('/')
  await button(page, 'Open the café example').click()
  await button(page, 'Cancel').click()
  await expect(title(page, START)).toBeFocused()
  await page.waitForTimeout(1000)
  await expect(title(page, START)).toBeVisible()
  await expect(button(page, 'Cancel')).toHaveCount(0)
  await button(page, 'Open the café example').click()
  await drop(page, simple('own.xlsx'))
  await expect(title(page, 'own.xlsx')).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(title(page, 'own.xlsx')).toBeVisible()
})

test('the file is chosen by keyboard, and progress does not take the focus from Cancel', async ({ page }) => {
  await holdFirstFile(page)
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByLabel('Choose a file').focus()
  await page.keyboard.press('Enter')
  await (await chooser).setFiles(simple('slow.xlsx'))
  await button(page, 'Cancel').focus()
  await page.waitForTimeout(500)
  await expect(button(page, 'Cancel')).toBeFocused()
})

for (const width of [1440, 1024, 375])
  for (const scheme of ['light', 'dark'] as const)
    test(`the first page is sound at ${width} px, ${scheme}, however far the number is followed`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      await page.goto('/')
      await sound(page)
      for (const name of [/Costs for the year/, /Loan interest, Year/, /Loan interest, Feb/, /Owed at the start, Feb/, /Owed at the start, Jan/]) await demo(page).locator('.parts').getByRole('button', { name }).click()
      await expect(button(page, 'Start again')).toBeVisible()
      await sound(page)
    })
