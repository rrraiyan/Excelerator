// What the browser tests share: opening a file and finding the parts of the page.
import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page } from '@playwright/test'
import type { File } from './books'

export const choose = (page: Page, file: File) => page.getByLabel('Choose a file').setInputFiles(file)
/** The heading of the page. */
export const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
export const rail = (page: Page) => page.getByRole('navigation', { name: 'Workbook' })
/** Where the open number is explained, beside the page or in its place. */
export const panel = (page: Page) => page.getByLabel('About this number', { exact: true })
/** The heading of the open number. */
export const number = (page: Page, name: string) => panel(page).getByRole('heading', { name, exact: true })
export const fold = (page: Page, name: string) => page.locator('summary').filter({ hasText: name })
export const grid = (page: Page) => page.getByRole('grid')
/** A cell of the grid by its row and column, both counted from 1. */
export const at = (page: Page, row: number, col: number) => grid(page).locator(`[role="row"][aria-rowindex="${row + 1}"] [aria-colindex="${col + 1}"]`)
export const selected = (page: Page) => grid(page).locator('[aria-selected="true"]')

export async function open(page: Page, file: File) {
  await page.goto('/')
  await choose(page, file)
  await expect(title(page, file.name)).toBeVisible({ timeout: 60_000 })
}

/** Presses a line of the rail, which a narrow page keeps behind Menu. */
export async function inRail(page: Page, name: string, which: 'page' | 'sheet' = 'page') {
  const menu = button(page, 'Menu')
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false') await menu.click()
  // A sheet can have the name of a page and stands below it.
  const found = rail(page).locator('button').filter({ has: page.getByText(name, { exact: true }) })
  await (which === 'page' ? found.first() : found.last()).click()
}
/** The map of the sheets, which is beside the one of the numbers. */
export async function toSheets(page: Page) {
  await inRail(page, 'Map')
  await page.getByRole('group', { name: 'Map of' }).getByRole('button', { name: 'Sheets' }).click()
}
/** Presses a box of a map. One that is out of view is brought into it by the focus, as with the keyboard. */
export async function pressBox(box: Locator) {
  await box.focus()
  await box.click()
}
export async function openSheet(page: Page, sheet: string) {
  await inRail(page, sheet, 'sheet')
  await expect(title(page, sheet)).toBeVisible()
}
export async function goTo(page: Page, address: string) {
  await page.getByRole('textbox', { name: 'Go to cell' }).fill(address)
  await button(page, 'Go').click()
}

/** A file dropped on the page. */
export async function drop(page: Page, file: File) {
  const data = await page.evaluateHandle(
    ({ name, bytes }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(bytes)], name))
      return transfer
    },
    { name: file.name, bytes: [...file.buffer] },
  )
  await page.dispatchEvent('body', 'drop', { dataTransfer: data })
}

/** How far the page scrolls sideways. */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

/** No serious accessibility fault, and nothing that scrolls the page sideways. */
export async function sound(page: Page) {
  const faults = (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(faults.map((v) => `${v.id}: ${v.nodes.map((node) => node.target).join(' ')}`)).toEqual([])
  expect(await sideways(page)).toBe(0)
}
