// Every screen on every width: no serious accessibility fault and nothing that scrolls sideways. And workbooks with very many sheets.
import { expect, test, type Page } from '@playwright/test'
import { type FixtureCell } from '../fixtures/make'
import { book, many, noResult, plan, upload } from './books'
import { at, button, choose, fold, inRail, number, open, openSheet, panel, rail, sideways, sound, title, toSheets, pressBox } from './page'

for (const width of [360, 768, 1024, 1280, 1440])
  for (const scheme of ['light', 'dark'] as const)
    test(`every screen is sound at ${width} px, ${scheme}`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      await page.goto('/')
      await sound(page)
      await choose(page, upload('text.xlsx', 'hello'))
      await expect(page.getByRole('status')).toContainText('not an Excel')
      await sound(page)

      await choose(page, plan())
      await expect(title(page, 'Cafe plan 2027.xlsx')).toBeVisible()
      await sound(page)
      const menu = button(page, 'Menu')
      if (await menu.isVisible()) {
        await menu.click()
        await sound(page)
        await menu.click()
      }
      await inRail(page, 'Worth checking')
      await button(page, 'I have looked at this').first().click()
      await sound(page)
      await openSheet(page, 'Suppliers')
      await fold(page, 'What the lists hold').click()
      await fold(page, 'Add a note').click()
      await sound(page)
      await openSheet(page, 'Costs')
      await at(page, 5, 2).click()
      await expect(number(page, 'Cost per day')).toBeVisible()
      for (const name of ['The Excel formula', 'Add a note', 'Is the name wrong?']) await fold(page, name).last().click()
      await sound(page)
      await inRail(page, 'Results')
      await button(page, /^Profit, Year 1/).first().click()
      await panel(page).getByRole('button', { name: /^Total sales/ }).click()
      await expect(number(page, 'Total sales')).toBeVisible()
      await sound(page)
      await inRail(page, 'Map')
      await expect(page.getByRole('region', { name: 'The number and what it is linked to' })).toBeVisible()
      await sound(page)
      await toSheets(page)
      await sound(page)
      await inRail(page, 'Try a number')
      await button(page, /^Cups per year/).click()
      await button(page, 'More').click()
      await expect(panel(page).getByText('4 numbers moved in all.')).toBeVisible()
      await sound(page)
      await button(page, 'What it moves').click()
      await expect(panel(page).getByText('It can move 4 numbers')).toBeVisible()
      await sound(page)
      await inRail(page, 'Results')
      await fold(page, 'What is kept on this device').click()
      await button(page, 'Delete everything saved on this device').click()
      await sound(page)

      // The hard one: 200 sheets, long names, wide numbers and an error.
      await choose(page, many())
      await expect(title(page, 'Everything we spend 2027.xlsx')).toBeVisible()
      await sound(page)
      await button(page, /^Everything we spend in all/).click()
      await expect(number(page, 'Everything we spend in all the places we buy from')).toBeVisible()
      await sound(page)
      await inRail(page, 'Map')
      await sound(page)
      await openSheet(page, 'Total')
      await sound(page)
      await choose(page, noResult())
      await expect(title(page, 'list.xlsx')).toBeVisible()
      await sound(page)
    })

/** A name longer than any screen, in the file, a sheet and a cell. */
const LONG = 'Averylongsheetname'.repeat(12).slice(0, 200)
const wide = () => {
  const names = [LONG, ...Array.from({ length: 29 }, (_, i) => `Step ${i + 1}`)]
  return book(
    `${LONG}.xlsx`,
    names.map((name, i) => ({ name, cells: { A1: { value: LONG }, B1: i ? { formula: `'${names[i - 1]}'!B1+1`, value: i + 1 } : { value: 1 } } as Record<string, FixtureCell> })),
  )
}

for (const width of [1280, 360])
  test(`nothing scrolls sideways at ${width} px with 30 sheets and a very long name`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await open(page, wide())
    expect(await sideways(page)).toBe(0)
    await openSheet(page, LONG)
    expect(await sideways(page)).toBe(0)
    await at(page, 1, 1).click()
    await expect(number(page, 'A1')).toBeVisible()
    await expect(panel(page).locator('.now strong')).toHaveText(LONG)
    expect(await sideways(page)).toBe(0)
  })

// 200 sheets

const lane = (page: Page) => page.getByRole('region', { name: 'How the sheets fit together' }).getByRole('group', { name: 'Typed in' })

test('with 200 sheets the rail scrolls by itself, counts its groups and keeps the open sheet in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page, many())
  await expect(rail(page).getByRole('heading')).toHaveText(['Sheets with results 1', 'Sheets with typed numbers 198', 'Other sheets 1'])
  expect((await rail(page).boundingBox())!.height).toBe(800)
  expect(await rail(page).evaluate((e) => e.scrollHeight)).toBeGreaterThan(2000)
  // The way to another file stays in view.
  await expect(button(page, 'Open another file')).toBeInViewport()
  // A name that is cut here is complete in the page.
  await openSheet(page, 'Regional warehouse costs, Q1 27')
  await page.getByRole('group', { name: 'Used by' }).getByRole('button', { name: 'Total' }).click()
  await openSheet(page, 'Total')
  const gets = page.getByRole('group', { name: 'Uses', exact: true })
  await expect(gets.getByRole('button')).toHaveCount(9)
  await gets.getByRole('button', { name: 'Show all 198' }).click()
  await expect(gets.getByRole('button')).toHaveCount(198)
  await gets.getByRole('button', { name: 'In 198', exact: true }).click()
  await expect(title(page, 'In 198')).toBeFocused()
  await expect(rail(page).locator('[aria-current="page"]')).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await openSheet(page, 'বিক্রির হিসাব')
  await expect(at(page, 1, 1)).toHaveText('Amount 2')
})

test('a lane of more than 12 sheets shows 12, and all when asked', async ({ page }) => {
  await open(page, many())
  await toSheets(page)
  await expect(lane(page).getByRole('listitem')).toHaveCount(12)
  await expect(page.getByText(/^Total uses In 1, .* and 193 more\. No other sheet uses it\.$/)).toBeVisible()
  await pressBox(button(page, 'Show all 198'))
  await expect(lane(page).getByRole('listitem')).toHaveCount(198)
  await pressBox(lane(page).getByRole('button', { name: /^In 150/ }))
  await button(page, 'Open In 150').click()
  await expect(title(page, 'In 150')).toBeVisible()
  // Back, all are still shown and the map is where it was.
  await page.goBack()
  await expect(lane(page).getByRole('listitem')).toHaveCount(198)
  await expect(lane(page).getByRole('button', { name: /^In 150/ })).toBeInViewport()
})

test('up to 40 sheets the groups have no count', async ({ page }) => {
  await open(page, plan())
  await expect(rail(page).getByRole('heading').first()).toHaveText('Sheets with results')
})

test('a wide number is never cut on the page', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page, many())
  const whole = (e: Element) => e.getBoundingClientRect().height < 1.6 * parseFloat(getComputedStyle(e).fontSize)
  const shown = page.getByText('123,456,789,012,000')
  expect(await shown.evaluate(whole)).toBe(true)
  await button(page, /^A very wide number/).click()
  await expect(number(page, 'A very wide number')).toBeVisible()
  expect(await panel(page).locator('.now strong').evaluate(whole)).toBe(true)
})

test('a wide number is whole on its sheet when there is room', async ({ page }) => {
  await open(page, many())
  await openSheet(page, 'Total')
  const cell = at(page, 2, 2)
  await expect(cell).toHaveText('123,456,789,012,000')
  // A copy as wide as its text shows what is needed. scrollWidth is rounded and misses a pixel, which is enough for the dots.
  const [has, needs] = await cell.evaluate((e) => {
    const copy = e.parentElement!.appendChild(e.cloneNode(true) as HTMLElement)
    copy.style.width = 'max-content'
    const widths = [e, copy].map((x) => x.getBoundingClientRect().width)
    copy.remove()
    return widths
  })
  expect(has).toBeGreaterThanOrEqual(needs!)
})
