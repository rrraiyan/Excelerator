// The short tour: offered, done in the real screens, and never in the way.
import { expect, test, type Page } from '@playwright/test'
import { big, book, cafe, f, n, noResult, simple, styles, text } from './books'
import { at, button, choose, inRail, number, open, openSheet, panel, rail, sound, title } from './page'

const tour = (page: Page) => page.getByRole('region', { name: 'Tour', exact: true })
const says = (page: Page, heading: string) => expect(tour(page).getByRole('heading', { name: heading })).toBeVisible()
const START = 'Show me around'
const HELP = 'Do it for me'
const EXAMPLE = 'Riverside Café plan 2027.xlsx'

async function example(page: Page) {
  await page.goto('/')
  await button(page, 'Open the café example').click()
  await expect(title(page, EXAMPLE)).toBeVisible()
}

/** What the tour points at is in view, and the tour does not cover it. */
async function pointsAt(page: Page, inside: string) {
  const aim = page.locator('.aim')
  await expect(aim).toHaveCount(1)
  await expect(aim).toContainText(inside)
  await expect
    .poll(async () => {
      const [target, coach] = [(await aim.boundingBox())!, (await tour(page).boundingBox())!]
      const apart = target.y >= coach.y + coach.height || target.y + target.height <= coach.y || target.x >= coach.x + coach.width || target.x + target.width <= coach.x
      return apart && target.y >= 0 && target.y < page.viewportSize()!.height - 40
    })
    .toBe(true)
}

/** The Menu button is in the window, with nothing over it. */
const uncovered = (page: Page) =>
  expect
    .poll(() =>
      button(page, 'Menu').evaluate((e) => {
        const { x, y, width, height } = e.getBoundingClientRect()
        return y >= 0 && e.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }),
    )
    .toBe(true)

test('the whole tour by keyboard alone, on the example', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Open the café example').focus()
  await page.keyboard.press('Enter')
  await expect(title(page, EXAMPLE)).toBeFocused()
  await expect(tour(page)).toContainText('Four small steps show you how to find your way around it.')
  // It stands above the heading, and nothing has begun.
  await expect(tour(page).getByText(HELP)).toHaveCount(0)
  for (let i = 0; i < 5 && !(await button(page, START).evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')

  await says(page, 'Start with a result')
  await expect(tour(page)).toContainText('These are the numbers this file works out. Press Profit for the year.')
  await expect(tour(page).getByRole('list', { name: '0 of 4 steps done' })).toBeVisible()
  await expect(button(page, HELP)).toBeFocused()
  await pointsAt(page, 'Profit for the year')
  await page.keyboard.press('Enter')

  await expect(number(page, 'Profit for the year')).toBeVisible()
  await says(page, 'Follow it back')
  await expect(tour(page).getByRole('list', { name: '1 of 4 steps done' })).toBeVisible()
  await pointsAt(page, 'Sales for the year')
  await expect(button(page, HELP)).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(number(page, 'Customers a day, Jan')).toBeVisible()
  await says(page, 'Try a different number')
  await pointsAt(page, 'Only a try')
  await expect(button(page, HELP)).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(panel(page).locator('.effects li').first()).toContainText('was 49,032.19')
  await says(page, 'See what to question')
  await expect(button(page, HELP)).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(title(page, 'Worth checking')).toBeVisible()
  await says(page, 'You know your way around')
  await expect(tour(page)).toContainText('You can open any number, follow it back, try a change and see what to question.')
  await expect(page.locator('.aim')).toHaveCount(0)
  await expect(button(page, 'Finish')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tour(page)).toHaveCount(0)
  await expect(title(page, 'Worth checking')).toBeFocused()
  // It can be had again, from the page about the file.
  await inRail(page, 'Results')
  await expect(tour(page)).toHaveCount(0)
  await button(page, START).click()
  await says(page, 'Start with a result')
  await expect(button(page, HELP)).toBeFocused()
})

test('each step is done by the person’s own hand too, wherever they do it', async ({ page }) => {
  await example(page)
  await button(page, START).click()
  await page.getByRole('region', { name: 'Results' }).getByRole('button', { name: /^Loan left/ }).click()
  await says(page, 'Follow it back')
  // Something else in between, and the tour waits.
  await button(page, 'Close').click()
  await says(page, 'Follow it back')
  await expect(tour(page)).toContainText('Press Profit for the year again')
  await openSheet(page, 'Sales')
  await says(page, 'Follow it back')
  await page.getByRole('searchbox').fill('price coffee')
  await page.getByRole('search').getByRole('button', { name: /^Coffee, Price/ }).click()
  await says(page, 'Try a different number')
  await expect(tour(page)).toContainText('Move the slider and watch the results change. Your file stays as it is.')
  // Without such a number open, it says which one to open.
  await inRail(page, 'Results')
  await expect(tour(page)).toContainText('Open a number someone typed, such as Customers a day, Jan')
  await openSheet(page, 'Prices')
  await at(page, 4, 2).click()
  await panel(page).getByRole('slider').press('ArrowRight')
  await says(page, 'See what to question')
  await inRail(page, 'Worth checking')
  await says(page, 'You know your way around')
})

test('Do it for me finds its way from anywhere', async ({ page }) => {
  await example(page)
  await button(page, START).click()
  await inRail(page, 'Worth checking')
  await says(page, 'Start with a result')
  await button(page, HELP).click()
  await expect(number(page, 'Profit for the year')).toBeVisible()
  await button(page, 'Close').click()
  await button(page, HELP).click()
  await says(page, 'Try a different number')
  await openSheet(page, 'Old prices')
  await button(page, HELP).click()
  await expect(number(page, 'Customers a day, Jan')).toBeVisible()
  await says(page, 'See what to question')
  await expect(panel(page).getByRole('textbox', { name: /number to try/ })).toHaveValue('130')
})

test('it is offered and can be refused or stopped, and is not offered again for the next file', async ({ page }) => {
  await open(page, cafe())
  await expect(tour(page)).toContainText('New to this file?')
  await button(page, 'No thanks').click()
  await expect(tour(page)).toHaveCount(0)
  await expect(title(page, 'cafe.xlsx')).toBeFocused()
  await button(page, START).click()
  await button(page, 'Stop').click()
  await expect(tour(page)).toHaveCount(0)
  await expect(title(page, 'cafe.xlsx')).toBeFocused()
  await expect(button(page, START)).toBeVisible()
  await choose(page, cafe('other.xlsx'))
  await expect(title(page, 'other.xlsx')).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
  await expect(button(page, START)).toBeVisible()
})

test('a second file ends the tour of the first', async ({ page }) => {
  await example(page)
  await button(page, START).click()
  await choose(page, cafe())
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await expect(page.getByText(HELP)).toHaveCount(0)
})

test('steps a file cannot do are not promised, and the count follows', async ({ page }) => {
  await open(page, book('wrong.xlsx', [{ name: 'S', cells: { A1: text('Price'), B1: n(2), A2: text('Twice'), B2: f('B1*2', 9) } }], styles))
  await expect(tour(page)).toContainText('Three small steps')
  await button(page, START).click()
  await button(page, HELP).click()
  await button(page, HELP).click()
  await expect(number(page, 'Price')).toBeVisible()
  await expect(tour(page).getByRole('list', { name: '2 of 3 steps done' })).toBeVisible()
  await says(page, 'See what to question')
  await button(page, HELP).click()
  await expect(tour(page)).toContainText('You can open any number, follow it back and see what to question.')

  await page.reload()
  await choose(page, noResult())
  await expect(tour(page)).toContainText('Two small steps')
  await button(page, START).click()
  await says(page, 'Try a different number')
  await expect(tour(page)).toContainText('Open a number someone typed, such as Item 2, Cost.')
  await button(page, HELP).click()
  await expect(panel(page).getByRole('button', { name: 'Put it back' })).toBeVisible()
  // Nothing unusual was found in it, and the step does not say otherwise.
  await expect(tour(page)).toContainText('Open Worth checking. Nothing was found in this file, and the page says what we look for.')

  for (const file of [simple('one.xlsx'), big()]) {
    await page.goto('/')
    await choose(page, file)
    await expect(title(page, file.name)).toBeVisible()
    await expect(tour(page)).toHaveCount(0)
    await expect(button(page, START)).toHaveCount(0)
  }
})

for (const width of [1440, 1024, 375])
  for (const scheme of ['light', 'dark'] as const)
    test(`the tour is sound at ${width} px, ${scheme}, and covers nothing it points at`, async ({ page }) => {
      test.setTimeout(60_000)
      await page.setViewportSize({ width, height: 812 })
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      await example(page)
      await sound(page)
      await button(page, START).click()
      for (const [heading, points] of [['Start with a result', 'Profit for the year'], ['Follow it back', 'Sales for the year'], ['Try a different number', 'Only a try']]) {
        await says(page, heading!)
        await pointsAt(page, points!)
        await sound(page)
        await button(page, HELP).click()
      }
      await says(page, 'See what to question')
      await sound(page)
      const menu = button(page, 'Menu')
      if (await menu.isVisible()) {
        await expect(tour(page)).toContainText('It is in the menu at the top.')
        await expect(menu).toHaveClass(/aim/)
        await uncovered(page)
        await menu.click()
        await expect(rail(page).getByRole('button', { name: /Worth checking/ })).toBeInViewport()
      } else await pointsAt(page, 'Worth checking')
      await rail(page).getByRole('button', { name: /Worth checking/ }).click()
      await says(page, 'You know your way around')
      await sound(page)
    })

test('moving the slider at 375 px does not move the page away from under the finger', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await example(page)
  await button(page, START).click()
  await button(page, HELP).click()
  await button(page, HELP).click()
  await pointsAt(page, 'Only a try')
  const slider = panel(page).getByRole('slider')
  const before = (await slider.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width * 0.7, before.y + before.height / 2, { steps: 5 })
  await says(page, 'See what to question')
  const after = (await slider.boundingBox())!
  // The old values that appear above it need more lines.
  expect(Math.abs(after.y - before.y)).toBeLessThan(2)
  await uncovered(page)
  await page.mouse.up()
  await expect(panel(page).locator('.effects li').first()).toContainText('was')
})
