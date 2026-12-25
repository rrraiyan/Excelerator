// The example that a link can open at once, and the page as a host like GitHub Pages serves it: in a folder, and with no rules of its own.
import { expect, type Locator, type Page, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { cafe } from './books'
import { button, choose, inRail, number, panel, rail, sound, title } from './page'

const EXAMPLE = 'Riverside Café plan 2027.xlsx'
const HOSTED = 'http://127.0.0.1:4175/Excelerator/'
const tour = (page: Page) => page.getByRole('region', { name: 'Tour', exact: true })
const quick = (page: Page) => page.getByRole('region', { name: 'What if?' })
const results = (page: Page) => page.getByRole('region', { name: 'Results' })
/** Whether it takes room on the page, and is not only there for screen readers. */
const seen = (list: Locator) => list.evaluate((ul) => ul.clientHeight > 1)
const profit = (page: Page) => results(page).getByRole('button', { name: /^Profit for the year/ })

async function example(page: Page) {
  await page.goto('/?example')
  await expect(title(page, EXAMPLE)).toBeVisible()
}

// The link

test('the link opens the example at once, says what it is, and leads to a file of one’s own', async ({ page }) => {
  await example(page)
  await expect(tour(page)).toContainText('This café is made up, so play with anything')
  await expect(rail(page)).toContainText('This is an example. Your own file stays on this device.')
  await page.reload()
  await expect(title(page, EXAMPLE)).toBeVisible()

  const chosen = page.waitForEvent('filechooser')
  await tour(page).getByRole('button', { name: 'Open your own file' }).click()
  await (await chosen).setFiles(cafe())
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await expect(tour(page)).toContainText('New to this file?')
  await expect(button(page, 'Open your own file')).toHaveCount(0)
  await expect(button(page, 'Open another file')).toBeVisible()
  // Loading the page again must not put the example in the place of the file.
  expect(new URL(page.url()).search).toBe('')
  await page.reload()
  await expect(title(page, 'Understand any Excel file')).toBeVisible()
})

test('after the tour of the example, the way to a file of one’s own stays', async ({ page }) => {
  await example(page)
  await button(page, 'No thanks').click()
  await expect(tour(page)).toHaveCount(0)
  await expect(rail(page).getByRole('button', { name: 'Open your own file' })).toBeVisible()
})

test('without the example, the link still leads to the first page', async ({ page }) => {
  await page.route('**/cafe.xlsx', (route) => route.abort())
  await page.goto('/?example')
  await expect(page.getByRole('status')).toContainText('The example could not be opened.')
  await choose(page, cafe())
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
})

test('a link that was shared, with something added to it, still opens the example', async ({ page }) => {
  await page.goto('/?example&fbclid=abc')
  await expect(title(page, EXAMPLE)).toBeVisible()
  expect(new URL(page.url()).search).toBe('?example')
})

test('going back from a file of one’s own does not bring the example to the address', async ({ page }) => {
  await example(page)
  await inRail(page, 'Map')
  await inRail(page, 'Worth checking')
  await choose(page, cafe())
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await page.goBack()
  await expect.poll(() => new URL(page.url()).search).toBe('')
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
})

// Trying a number beside the results

test('a number can be tried beside the results, which follow it', async ({ page }) => {
  await example(page)
  const choice = quick(page).getByRole('combobox', { name: 'Number to change' })
  await choice.focus()
  await choice.selectOption({ label: 'Coffee, Price' })
  await expect(quick(page).getByRole('textbox')).toHaveValue('3.40')
  await expect(choice).toBeFocused()
  await quick(page).getByRole('textbox').fill('3.6')
  await quick(page).getByRole('textbox').press('Enter')
  await expect(profit(page)).toContainText('was 49,032.19')
  await expect(profit(page)).toContainText('57,075.40')
  await expect(quick(page)).toContainText('54 numbers moved in all.')
  // The results beside it say it, so nothing says it again.
  expect(await seen(quick(page).locator('.effects'))).toBe(false)
  // A screen reader is told all the same.
  await expect(quick(page).locator('.effects')).not.toHaveCSS('display', 'none')
  await expect(quick(page).locator('[aria-live=polite]')).toContainText('was 49,032.19')
  await expect(button(page, 'Put everything back')).toHaveCount(0)

  // A second one, and the bar says what is tried.
  await choice.selectOption({ label: 'Tea, Price' })
  await quick(page).getByRole('button', { name: 'More' }).click()
  await expect(page.getByText(/^Trying: Coffee, Price 3.60 and Tea, Price/)).toBeVisible()
  await button(page, 'Put everything back').click()
  await expect(profit(page)).not.toContainText('was')

  await choice.selectOption({ label: 'Coffee, Price' })
  await quick(page).getByRole('slider').press('PageUp')
  await expect(profit(page)).toContainText('was 49,032.19')
  await quick(page).getByRole('button', { name: 'See them all' }).click()
  await expect(number(page, 'Coffee, Price')).toBeVisible()
  await expect(panel(page)).toContainText('It can move 54 numbers')
  await expect(quick(page)).toHaveCount(0)
  await button(page, 'Close').click()
  await expect(choice).toHaveValue(/.+/)
  await quick(page).getByRole('button', { name: 'Put it back' }).click()
  await expect(profit(page)).not.toContainText('was')
})

test('a number tried elsewhere is named at the top of the results', async ({ page }) => {
  await example(page)
  await quick(page).getByRole('button', { name: 'More' }).click()
  await expect(profit(page)).toContainText('was')
  await expect(page.getByText(/^Trying: /)).toHaveCount(0)
  await inRail(page, 'Worth checking')
  await expect(page.getByText(/^Trying: /)).toBeVisible()
  await inRail(page, 'Results')
  await expect(page.getByText(/^Trying: /)).toBeVisible()
  await button(page, 'Put everything back').click()
  await expect(profit(page)).not.toContainText('was')
})

test('with the results folded, the card says what moves', async ({ page }) => {
  await example(page)
  await results(page).locator('summary').first().click()
  await quick(page).getByRole('button', { name: 'More' }).click()
  await expect(quick(page).getByRole('listitem').first()).toContainText('was 49,032.19')
  expect(await seen(quick(page).locator('.effects'))).toBe(true)
})

test('folded, it says in the bar what is tried', async ({ page }) => {
  await example(page)
  await quick(page).getByRole('button', { name: 'More' }).click()
  await expect(profit(page)).toContainText('was')
  await quick(page).locator('summary').click()
  await expect(page.getByText(/^Trying: /)).toBeVisible()
})

test('the parts of the first result are drawn, with where they were', async ({ page }) => {
  await example(page)
  const parts = page.locator('main .parts')
  await expect(parts).toContainText('Sales for the year')
  await expect(parts.locator('.total')).toContainText('Profit for the year')
  await expect(parts.locator('.bar')).toHaveCount(2)
  await expect(parts.locator('.was')).toHaveCount(0)
  await quick(page).getByRole('slider').press('PageUp')
  await expect(parts.locator('.was').first()).toBeVisible()
  await parts.getByRole('button', { name: /^minus Costs for the year/ }).click()
  await expect(number(page, 'Costs for the year')).toBeVisible()
  await expect(parts).toHaveCount(0)
})

for (const width of [1440, 1024, 390])
  for (const scheme of ['light', 'dark'] as const)
    test(`the example is sound at ${width} px, ${scheme}, while a number is tried`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 })
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      await example(page)
      await quick(page).getByRole('button', { name: 'More' }).click()
      await expect(profit(page)).toContainText('was')
      // Where the results are out of view, the change shows here.
      if (width === 390) await expect(quick(page).getByRole('listitem').first()).toContainText('was 49,032.19')
      await sound(page)
    })

test('at 390 px the slider stays under the finger', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 })
  await example(page)
  const slider = quick(page).getByRole('slider')
  await slider.scrollIntoViewIfNeeded()
  const before = (await slider.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width * 0.7, before.y + before.height / 2, { steps: 5 })
  await expect(quick(page).getByRole('listitem').first()).toContainText('was')
  expect(Math.abs((await slider.boundingBox())!.y - before.y)).toBeLessThan(2)
  await page.mouse.up()
})

// As it is hosted

test('works in a folder of a site that sends no rules, and asks for nothing from elsewhere', async ({ page }) => {
  const foreign: string[] = []
  const problems: string[] = []
  page.context().on('request', (r) => new URL(r.url()).origin !== new URL(HOSTED).origin && !r.url().startsWith('blob:') && foreign.push(r.url()))
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  const answer = (await page.goto(`${HOSTED}?example`))!
  expect(answer.headers()['content-security-policy']).toBeUndefined()
  await expect(page.getByText('We worked out all 260 formulas again and got the same answers as Excel.')).toBeVisible()
  await quick(page).getByRole('button', { name: 'More' }).click()
  await expect(profit(page)).toContainText('was 49,032.19')
  await inRail(page, 'Sales', 'sheet')
  await expect(title(page, 'Sales')).toBeVisible()
  expect(problems).toEqual([])
  expect(foreign).toEqual([])
})

test('there too, the browser stops the page and its worker from sending anything elsewhere', async ({ page }) => {
  let hits = 0
  const other = createServer((_, res) => {
    hits++
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end()
  })
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`
  const send = (to: string) =>
    fetch(to, { method: 'POST', body: 'x' }).then(
      () => 'sent',
      () => 'blocked',
    )
  try {
    const started = page.waitForEvent('worker')
    await page.goto(`${HOSTED}?example`)
    await expect(title(page, EXAMPLE)).toBeVisible()
    const worker = await started
    expect(worker.url()).toMatch(/^blob:/)
    expect(await worker.evaluate(send, url)).toBe('blocked')
    expect(await page.evaluate(send, url)).toBe('blocked')
    expect(hits).toBe(0)
    // The same from a page without the policy arrives, so it is the policy that stops it.
    await page.goto(`${HOSTED}licenses.txt`)
    expect(await page.evaluate(send, url)).toBe('sent')
    expect(hits).toBe(1)
  } finally {
    other.close()
  }
})

test('while what calculates is on its way, the page says so', async ({ page }) => {
  let arrive = () => {}
  const waits = new Promise<void>((resolve) => (arrive = resolve))
  await page.context().route('**/*.wasm', async (route) => {
    await waits
    await route.continue()
  })
  await page.goto(`${HOSTED}?example`)
  await expect(page.getByRole('status')).toContainText('Getting the calculator ready. This takes longest the first time.')
  await expect(button(page, 'Cancel')).toBeVisible()
  arrive()
  await expect(title(page, EXAMPLE)).toBeVisible()
})

test('without what calculates, the file opens and the page says how to get it', async ({ page }) => {
  await page.context().route('**/*.wasm', (route) => route.abort())
  await page.goto(`${HOSTED}?example`)
  await expect(title(page, EXAMPLE)).toBeVisible()
  await expect(page.locator('main')).toContainText('The calculator could not be loaded, so you see the results stored in the file. Load this page again to try once more.')
  await expect(page.locator('main')).not.toContainText('This workbook could not be calculated')
})

test('the licences of all that runs in the page come with it', async ({ request }) => {
  const text = await (await request.get(`${HOSTED}licenses.txt`)).text()
  for (const name of ['fflate', 'formualizer', 'react', 'react-dom', 'saxes', 'scheduler', 'xmlchars']) expect(text).toMatch(new RegExp(`^${name} \\d`, 'm'))
})
