// Worth checking: what looks unusual in a file, and ticking it off.
import { expect, test, type Page } from '@playwright/test'
import { answer, bigErrors, bigList, book, cafe, f, n, pattern, plan, simple, styles, text } from './books'
import { at, button, choose, fold, inRail, number, open, openSheet, panel, rail, selected, title } from './page'

const card = (page: Page, words: RegExp) => page.getByRole('main').getByRole('listitem').filter({ hasText: words })
const count = (page: Page) => rail(page).getByRole('button', { name: /^Worth checking/ })

test('each check says what, why and what to do, and Show me goes there', async ({ page }) => {
  await open(page, book('errors.xlsx', [{ name: 'S', cells: { A1: text('Half'), B1: f('C1/2', 2), C1: n(4), A30: text('Bad'), B30: f('1/0', { error: '#DIV/0!' }) } }, { name: 'Old', state: 'hidden', cells: { A1: n(7) } }], styles))
  await inRail(page, 'Worth checking')
  await expect(title(page, 'Worth checking')).toBeFocused()
  await expect(card(page, /#DIV/)).toContainText('1 cell on sheet S shows the error #DIV/0!')
  await expect(card(page, /#DIV/)).toContainText('The formula divides by zero or by an empty cell.')
  await expect(card(page, /#DIV/)).toContainText('No other cell uses it, so no result is affected.')
  await card(page, /#DIV/).getByRole('button', { name: 'Show me' }).click()
  await expect(title(page, 'S')).toBeVisible()
  await expect(number(page, 'Bad')).toBeFocused()
  await expect(panel(page)).toContainText('The formula divides by zero or by an empty cell.')
  await expect(selected(page)).toContainText('#DIV/0!')
  await expect(selected(page)).toBeInViewport()
  // Back leads to where the person came from.
  await button(page, 'Back').click()
  await expect(title(page, 'Worth checking')).toBeVisible()
  await card(page, /hidden/).getByRole('button', { name: 'Show me' }).click()
  await expect(title(page, 'Old')).toBeFocused()
  await expect(panel(page)).toHaveCount(0)
})

test('the summary names what is left to check, and a tick is kept', async ({ page }) => {
  const file = plan()
  await open(page, file)
  const trust = page.getByRole('region', { name: 'Can you trust it?' })
  await expect(trust).toContainText('3 things still worth checking')
  await expect(count(page)).toContainText('3')
  await trust.getByRole('button', { name: /#DIV/ }).click()
  await expect(title(page, 'Worth checking')).toBeFocused()

  const look = card(page, /#DIV/).getByRole('button', { name: 'I have looked at this' })
  await look.click()
  await expect(card(page, /#DIV/).getByRole('button', { name: 'Look at it again' })).toBeFocused()
  await expect(count(page)).toContainText('2')
  await page.reload()
  await choose(page, file)
  await expect(trust).toContainText('2 things still worth checking')
  await expect(trust.getByRole('button', { name: /#DIV/ })).toHaveCount(0)
  await inRail(page, 'Worth checking')
  await button(page, 'Look at it again').click()
  await expect(count(page)).toContainText('3')

  while (await button(page, 'I have looked at this').count()) await button(page, 'I have looked at this').first().click()
  await expect(page.getByText('All done. You have looked at everything on this list.')).toBeVisible()
  await inRail(page, 'Results')
  await expect(trust).toContainText('You have looked at everything on the list.')
})

test('a check about several cells lists them, marks them all, and speaks of one on the number', async ({ page }) => {
  const cells = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [[`A${i + 1}`, text(`Part ${i + 1}`)], [`B${i + 1}`, f(i % 2 ? '1/0' : 'NA()', { error: i % 2 ? '#DIV/0!' : '#N/A' })]]).flat())
  await open(page, book('errors.xlsx', [{ name: 'S', cells }], styles))
  await inRail(page, 'Worth checking')
  const list = card(page, /12 cells on sheet S/).getByRole('list')
  await expect(list.getByRole('button')).toHaveCount(8)
  await expect(list.getByRole('button').first()).toHaveText('Part 1 B1')
  await button(page, 'Show all 12').click()
  await expect(list.getByRole('button')).toHaveCount(12)
  await list.getByRole('button', { name: /^Part 12/ }).click()
  await expect(number(page, 'Part 12')).toBeFocused()
  await expect(page.locator('.grid .odd')).toHaveCount(12)
  await expect(panel(page)).toContainText('The formula divides by zero or by an empty cell. No other cell uses it, so no result is affected.')
  await expect(panel(page)).not.toContainText('Open the first one')
  await page.goBack()
  await expect(list.getByRole('button')).toHaveCount(12)
  await button(page, 'Show me').click()
  await expect(number(page, 'Part 1')).toBeFocused()
  await expect(panel(page)).toContainText('Usually a lookup that did not find what it looked for.')
})

test('a check that has not all its cells says which it shows', async ({ page }) => {
  await open(page, bigErrors(1000))
  await inRail(page, 'Worth checking')
  const list = card(page, /1000 cells on sheet People/).getByRole('list')
  const firstRows = page.getByText('These are the ones in the first rows.')
  await expect(firstRows).toHaveCount(0)
  await button(page, 'Show the 50 in the first rows').click()
  await expect(list.getByRole('button')).toHaveCount(50)
  await expect(firstRows).toBeVisible()
  // Few enough to show without a button, and one alone.
  for (const kept of [3, 1]) {
    await choose(page, bigErrors(6, kept))
    await inRail(page, 'Worth checking')
    await expect(card(page, /6 cells on sheet People/).getByRole('listitem')).toHaveCount(kept > 1 ? kept : 0)
    await expect(firstRows).toBeVisible()
  }
  await choose(page, book('many.xlsx', [{ name: 'S', cells: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`A${i + 1}`, f('NA()', { error: '#N/A' })])) }]))
  await expect(title(page, 'many.xlsx')).toBeVisible()
  await inRail(page, 'Worth checking')
  await expect(button(page, 'Show the first 100')).toBeVisible()
  // All of them, though as many as the most that are sent.
  await choose(page, book('hundred.xlsx', [{ name: 'S', cells: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`A${i + 1}`, f('NA()', { error: '#N/A' })])) }]))
  await expect(title(page, 'hundred.xlsx')).toBeVisible()
  await inRail(page, 'Worth checking')
  await expect(button(page, 'Show all 100')).toBeVisible()
})

test('a check about several sheets lists them, and each opens', async ({ page }) => {
  const hidden = Array.from({ length: 12 }, (_, i) => ({ name: `Old ${i + 1} `, state: 'hidden' as const, cells: { A1: n(i) } }))
  await open(page, book('hidden.xlsx', [{ name: 'In', cells: { A1: n(1) } }, { name: 'Out', cells: { A1: f('In!A1', 1) } }, ...hidden], styles))
  await inRail(page, 'Worth checking')
  const list = card(page, /12 sheets are hidden/).getByRole('list')
  await expect(list.getByRole('button')).toHaveCount(8)
  await card(page, /12 sheets are hidden/).getByRole('button', { name: 'Show all 12' }).click()
  await expect(list.getByRole('button')).toHaveCount(12)
  await expect(list.getByRole('button').last()).toHaveText('Old 12')
  await list.getByRole('button', { name: 'Old 12', exact: true }).click()
  await expect(title(page, 'Old 12')).toBeFocused()
  await page.goBack()
  await expect(list.getByRole('button')).toHaveCount(12)
  await expect(card(page, /12 sheets are not linked/).getByRole('list').getByRole('button')).toHaveCount(8)
  await card(page, /12 sheets are hidden/).getByRole('button', { name: 'Show me' }).click()
  await expect(title(page, 'Old 1')).toBeFocused()
})

test('what was looked at is no longer marked, until it is to be looked at again', async ({ page }) => {
  await open(page, pattern())
  const marked = page.locator('.grid .odd')
  const words = panel(page).getByText('The cells around it use a formula.')
  const look = async (count: number) => {
    await openSheet(page, 'S')
    await at(page, 9, 2).click()
    await expect(number(page, 'Month 9, Total')).toBeVisible()
    await expect(marked).toHaveCount(count)
    await expect(words).toHaveCount(count)
  }
  await look(1)
  await inRail(page, 'Worth checking')
  await button(page, 'I have looked at this').click()
  await look(0)
  await inRail(page, 'Worth checking')
  await button(page, 'Look at it again').click()
  await look(1)
})

test('a check about the workbook as a whole has nothing to show', async ({ page }) => {
  const link = '<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>'
  await open(
    page,
    book('links.xlsx', [{ name: 'S', cells: { A1: n(1) } }], {
      rels: '<Relationship Id="rId30" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="externalLinks/externalLink1.xml"/>',
      book: '<externalReferences><externalReference r:id="rId30"/></externalReferences>',
      parts: { 'xl/externalLinks/externalLink1.xml': link },
    }),
  )
  await inRail(page, 'Worth checking')
  await expect(card(page, /links to another file/)).toBeVisible()
  await expect(button(page, 'Show me')).toHaveCount(0)
  await expect(button(page, 'I have looked at this')).toBeVisible()
})

test('a typed number among formulas is named with the name the person gave', async ({ page }) => {
  await open(page, pattern())
  await inRail(page, 'Worth checking')
  await expect(card(page, /Month 9, Total on sheet S is a typed number/)).toBeVisible()
  await button(page, 'Show me').click()
  await expect(number(page, 'Month 9, Total')).toBeFocused()
  await expect(panel(page)).toContainText('The cells around it use a formula.')
})

test('with nothing found, says which checks were run', async ({ page }) => {
  const none = page.getByText('Nothing found by the checks we run.')
  await open(page, answer(21, 42))
  await expect(none).toBeVisible()
  await button(page, 'See what we look for').click()
  await expect(none).toBeVisible()
  await expect(page.getByText('We look for errors, links to other files, hidden sheets, sheets that are not linked to the others, typed numbers in a row of formulas, and results we could not confirm.')).toBeVisible()
  await choose(page, cafe())
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  // No result was compared here, so that check is not named.
  await choose(page, book('dice.xlsx', [{ name: 'Game', cells: { A1: text('Throw'), B1: f('RAND()*6', 3) } }]))
  await expect(title(page, 'dice.xlsx')).toBeVisible()
  await inRail(page, 'Worth checking')
  await expect(page.getByText('We look for errors, links to other files, hidden sheets, sheets that are not linked to the others, and typed numbers in a row of formulas.')).toBeVisible()
})

test('a very large file says which checks saw only its first rows', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, bigList())
  await inRail(page, 'Worth checking')
  await expect(page.getByText('In a file this large, typed numbers in a row of formulas are looked for only in the first rows of each sheet.')).toBeVisible()
  await expect(page.getByText('We look for errors, links to other files and hidden sheets.')).toBeVisible()
})

test('a tick the device did not keep stays, and the page says so', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('no', 'QuotaExceededError')
    }
  })
  await open(page, plan())
  await inRail(page, 'Worth checking')
  await button(page, 'I have looked at this').first().click()
  await expect(button(page, 'Look at it again')).toBeVisible()
  await expect(page.getByText('Could not be saved on this device.')).toBeVisible()
})

test('many checks show 30, and the rest when asked', async ({ page }) => {
  await open(page, book('faults.xlsx', Array.from({ length: 40 }, (_, i) => ({ name: `Sheet ${i + 1}`, cells: { A1: f('1/0', { error: '#DIV/0!' }) } }))))
  // The summary names a few of them.
  await expect(page.getByRole('region', { name: 'Can you trust it?' }).getByRole('button', { name: /#DIV/ })).toHaveCount(4)
  await button(page, 'See all 40').click()
  await expect(button(page, 'Show me')).toHaveCount(30)
  await button(page, 'Show all 40').click()
  await expect(button(page, 'Show me')).toHaveCount(40)
  await button(page, 'Show me').last().click()
  await expect(title(page, 'Sheet 40')).toBeVisible()
  await page.goBack()
  await expect(button(page, 'Show me')).toHaveCount(40)
  await expect(fold(page, 'What the lists hold')).toHaveCount(0)
  await choose(page, simple('fine.xlsx'))
  await expect(title(page, 'fine.xlsx')).toBeVisible()
})
