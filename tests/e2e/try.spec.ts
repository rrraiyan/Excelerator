// Trying a different number: the controls, what changes with them, and putting everything back.
import { writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { type FixtureCell, type FixtureExtras, MAIN, rel } from '../fixtures/make'
import { big, book, cafe, f, n, simple, states, styles, text } from './books'
import { at, button, choose, inRail, number, open, openSheet, panel, sound, title } from './page'

const box = (page: Page) => panel(page).getByRole('textbox', { name: /, number to try$/ })
const slider = (page: Page) => panel(page).getByRole('slider')
const effects = (page: Page) => panel(page).locator('.effects li')
const bar = (page: Page) => page.locator('.trying')
const results = (page: Page) => page.getByRole('region', { name: 'Results' }).getByRole('listitem')
const controls = (page: Page) => panel(page).getByRole('heading', { name: 'Try a different number' })

/** Opens a cell of a sheet. */
async function cell(page: Page, sheet: string, row: number, col: number, name: string) {
  await openSheet(page, sheet)
  await at(page, row, col).click()
  await expect(number(page, name)).toBeVisible()
}

test('a tried number changes the results everywhere, names itself and can be put back', async ({ page }) => {
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await expect(controls(page)).toBeVisible()
  await expect(box(page)).toHaveValue('120')
  await expect(effects(page)).toHaveText(['Profit, Year 1480,000'])
  await expect(panel(page).getByText('Only a try. Your file is not changed.')).toBeVisible()
  await expect(button(page, 'Put it back')).toHaveCount(0)
  await expect(bar(page)).toHaveCount(0)

  await button(page, 'More').click()
  await expect(box(page)).toHaveValue('122')
  await expect(effects(page)).toHaveText(['Profit, Year 1was 480,000 588,000'])
  await expect(effects(page).locator('del')).toHaveText('was 480,000')
  await expect(panel(page).locator('.now strong')).toHaveText('was 120 122')
  // In the grid too.
  await expect(at(page, 2, 2)).toHaveText('was 120 122')
  await expect(at(page, 3, 2)).toHaveText('54,000')
  // The number that is open says it already.
  await expect(bar(page)).toHaveCount(0)

  await inRail(page, 'Results')
  await expect(bar(page)).toContainText('Trying: Price per cup 122. Your file is not changed.')
  await expect(results(page).first()).toContainText('was 480,000 588,000')
  await results(page).first().getByRole('button').click()
  await expect(panel(page).locator('.now strong')).toHaveText('was 480,000 588,000')
  // The sentence about the number of the file does not stand beside the tried one.
  await expect(page.getByTestId('state')).toHaveText('Only a try. Your file is not changed.')
  await expect(panel(page).locator('.parts li')).toHaveText(['Total saleswas 6,480,000 6,588,000', '−minus Total costs6,000,000', 'Comes towas 480,000 588,000'])
  await openSheet(page, 'Profit')
  await expect(at(page, 2, 2)).toHaveText('was 6,480,000 6,588,000')

  await button(page, 'Put everything back').click()
  await expect(bar(page)).toHaveCount(0)
  await expect(title(page, 'Profit')).toBeFocused()
  await expect(at(page, 2, 2)).toHaveText('6,480,000')
  await inRail(page, 'Results')
  await expect(page.locator('del')).toHaveCount(0)
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await expect(box(page)).toHaveValue('120')
})

test('two numbers are tried at once, and each can be put back alone', async ({ page }) => {
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await box(page).fill('100')
  await box(page).press('Enter')
  await expect(effects(page)).toContainText(['-600,000'])
  await cell(page, 'Costs', 4, 2, 'Supplies')
  await expect(bar(page)).toContainText('Trying: Price per cup 100.')
  await box(page).fill('4,000,000')
  await box(page).press('Enter')
  await expect(bar(page)).toContainText('Trying: Price per cup 100 and Supplies 4,000,000.')
  await expect(effects(page)).toHaveText(['Profit, Year 1was 480,000 -400,000'])
  await button(page, 'Put it back').click()
  await expect(box(page)).toHaveValue('4,200,000')
  // The button that had the focus is gone.
  await expect(box(page)).toBeFocused()
  await expect(bar(page)).toContainText('Trying: Price per cup 100.')
  await expect(effects(page)).toHaveText(['Profit, Year 1was 480,000 -600,000'])
  await cell(page, 'Costs', 3, 2, 'Pay')
  await button(page, 'Less').click()
  await cell(page, 'Costs', 4, 2, 'Supplies')
  await button(page, 'Less').click()
  await expect(bar(page)).toContainText('Trying: 3 different numbers.')
})

const percents: FixtureExtras = { rels: rel('rId900', 'styles', 'styles.xml'), parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="4"/><xf numFmtId="10"/><xf numFmtId="14"/></cellXfs></styleSheet>` } }
/** A price, a rate, a zero, a debt, a date and a number nothing uses. */
const kinds = () =>
  book('kinds.xlsx', [
    {
      name: 'S',
      cells: {
        A1: text('Price'), B1: { value: 3.4, style: 1 },
        A2: text('Rate'), B2: { value: 0.065, style: 2 },
        A3: text('Bonus'), B3: { value: 0 },
        A4: text('Debt'), B4: { value: -500 },
        A5: text('Start'), B5: { value: 46050, style: 3 },
        A6: text('Spare'), B6: { value: 7 },
        A8: text('Sum'), B8: { formula: 'B1*(1+B2)+B3+B4+B5*0', value: -496.379 },
      },
    },
  ], percents)

test('the box takes what people write, and says when it cannot read it', async ({ page }) => {
  await open(page, kinds())
  await cell(page, 'S', 1, 2, 'Price')
  await expect(box(page)).toHaveValue('3.40')
  await button(page, 'More').click()
  await expect(box(page)).toHaveValue('3.45')
  for (const [typed, shown] of [['1,250.5', '1,250.50'], ['(500)', '-500.00'], ['2.125', '2.125'], ['12%', '0.12']]) {
    await box(page).fill(typed!)
    await box(page).press('Enter')
    await expect(box(page)).toHaveValue(shown!)
  }
  const wrong = panel(page).getByText('Type a number, such as 1,250.5')
  await expect(wrong).toHaveCount(0)
  await box(page).fill('about 3')
  await box(page).press('Enter')
  await expect(box(page)).toHaveValue('about 3')
  await expect(wrong).toBeVisible()
  await expect(box(page)).toHaveAccessibleDescription('Type a number, such as 1,250.5')
  // What was tried before stays until there is another number.
  await expect(panel(page).locator('.now strong')).toHaveText('was 3.40 0.12')
  await sound(page)
  await button(page, 'Put it back').click()
  await expect(wrong).toHaveCount(0)
  await expect(box(page)).toHaveValue('3.40')
  // Leaving the box as it is tries nothing.
  await box(page).focus()
  await slider(page).focus()
  await expect(button(page, 'Put it back')).toHaveCount(0)

  await at(page, 2, 2).click()
  await expect(box(page)).toHaveValue('6.50%')
  await box(page).fill('12')
  await box(page).press('Enter')
  await expect(box(page)).toHaveValue('12.00%')
})

test('the slider goes from 0 to twice the number, a negative one the other way, and a zero has only the box', async ({ page }) => {
  await open(page, kinds())
  await cell(page, 'S', 1, 2, 'Price')
  await slider(page).press('End')
  await expect(box(page)).toHaveValue('6.80')
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '6.80')
  await slider(page).press('ArrowLeft')
  await expect(box(page)).toHaveValue('6.75')
  await slider(page).press('Home')
  await expect(box(page)).toHaveValue('0.00')
  await button(page, 'Less').click()
  await expect(box(page)).toHaveValue('0.00')
  await at(page, 4, 2).click()
  await expect(number(page, 'Debt')).toBeVisible()
  await slider(page).press('Home')
  await expect(box(page)).toHaveValue('-1,000')
  await slider(page).press('End')
  await expect(box(page)).toHaveValue('0')
  await at(page, 3, 2).click()
  await expect(number(page, 'Bonus')).toBeVisible()
  await expect(box(page)).toHaveValue('0')
  await expect(slider(page)).toHaveCount(0)
  await expect(button(page, 'More')).toHaveCount(0)
  await box(page).fill('25')
  await box(page).press('Enter')
  await expect(effects(page)).toContainText(['was'])
})

test('where nothing can be tried there are no controls, and one sentence says why', async ({ page }) => {
  await open(page, kinds())
  const starts = 'This is where it starts. Someone typed this number, so there is nothing further back.'
  await cell(page, 'S', 6, 2, 'Spare')
  await expect(panel(page).getByText('No formula uses this number, so changing it changes nothing else.')).toBeVisible()
  await expect(controls(page)).toHaveCount(0)
  // A date gets no words about it.
  await at(page, 5, 2).click()
  await expect(number(page, 'Start')).toBeVisible()
  await expect(panel(page).getByText(starts)).toBeVisible()
  await expect(panel(page).getByText(/No formula uses|cannot be tried/)).toHaveCount(0)

  await choose(page, simple('one.xlsx'))
  await cell(page, 'Data', 1, 1, 'A1')
  await expect(panel(page).getByText('No formula uses this number, so changing it changes nothing else.')).toBeVisible()
  // A list of choices or a chart can use it, without a formula.
  const own = '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>$A$1:$A$2</formula1></dataValidation></dataValidations>'
  await choose(page, book('own.xlsx', [{ name: 'S', xml: own }]))
  await cell(page, 'S', 1, 1, 'A1')
  await expect(panel(page).getByText('No formula uses this number, but a chart, a list of choices or a colour rule may.')).toBeVisible()
  const order = { name: 'Order', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="B1"><formula1>Choices!$A$1:$A$2</formula1></dataValidation></dataValidations>' }
  for (const more of [{ D1: n(5), E1: f('D1*2', 10) }, {}] as Record<string, FixtureCell>[]) {
    await choose(page, book('choices.xlsx', [order, { name: 'Choices', cells: { A1: n(3), ...more } }], styles))
    await cell(page, 'Choices', 1, 1, 'A1')
    await expect(panel(page).getByText('No formula uses this number, but a chart, a list of choices or a colour rule may.')).toBeVisible()
  }
  await choose(page, book('hidden.xlsx', [{ name: 'S', xml: own.replace('$A$1:$A$2', 'INDIRECT("A1")') }]))
  await cell(page, 'S', 1, 1, 'A1')
  await expect(panel(page).getByText('We see no formula that uses this number, but a link may be missing here.')).toBeVisible()
  await choose(page, book('rounded.xlsx', [{ name: 'S', cells: { A1: text('Price'), B1: n(2), A2: text('Twice'), B2: f('B1*2', 4) } }], { ...styles, book: '<calcPr fullPrecision="0"/>' }))
  await cell(page, 'S', 1, 2, 'Price')
  await expect(panel(page).getByText('This file rounds every number to what it shows, so other numbers cannot be tried here.')).toBeVisible()
  await expect(controls(page)).toHaveCount(0)
  await choose(page, book('wrong.xlsx', [{ name: 'S', cells: { A1: text('Price'), B1: n(2), A2: text('Twice'), B2: f('B1*2', 9) } }], styles))
  await cell(page, 'S', 1, 2, 'Price')
  await expect(panel(page).getByText('We could not confirm any result in this file, so other numbers cannot be tried here.')).toBeVisible()
  await choose(page, big())
  await cell(page, 'People', 2, 2, 'Person 2, Paid')
  await expect(panel(page).getByText('This file is too large to try other numbers here.')).toBeVisible()
})

/** Every result can be another one in Excel once the number is changed: Total is never confirmed, and Found hides a lookup. */
const unsure = () =>
  book('unsure.xlsx', [{ name: 'S', cells: { A1: text('Key'), B1: n(2), A2: text('Found'), B2: f('IFERROR(VLOOKUP(B1,D1:E3,2),0)', 20), D1: n(1), E1: n(10), D2: n(2), E2: n(20), D3: n(3), E3: n(30), A4: text('Total'), B4: f('B1+1', 77) } }], styles)
const WORDS = 'Excel may show something else here'

test('a result we are not sure of has words in place of a number, wherever it stands', async ({ page }) => {
  await open(page, unsure())
  await cell(page, 'S', 1, 2, 'Key')
  await button(page, 'More').click()
  await expect(effects(page)).toHaveText([`Foundwas 20 ${WORDS}`, `Totalwas 77 ${WORDS}`])
  await expect(at(page, 2, 2)).toHaveText('was 20 Excel may differ')
  await inRail(page, 'Results')
  await expect(results(page)).toHaveText([`Foundwas 20 ${WORDS}`, `Totalwas 77 ${WORDS}`])
  await results(page).last().getByRole('button').click()
  await expect(panel(page).locator('.now strong')).toHaveText(`was 77 ${WORDS}`)
  await expect(panel(page).locator('.parts .total')).toHaveCount(0)
  await sound(page)
  await button(page, 'Put everything back').click()
  await expect(results(page).first()).toHaveText('Found20')
})

/** Holds each try back for a while, as a slow workbook does, and counts them. */
const slowTries = (page: Page, ms: number) =>
  page.addInitScript((ms) => {
    const seen = window as unknown as { tries: number[]; refuse?: { kept?: true }; back?: number }
    seen.tries = []
    window.Worker = class extends Worker {
      #last = Promise.resolve()
      override postMessage(message: { id: number; ask?: { type: string; edits: { value: number }[] } }) {
        const tried = message.ask?.type === 'try' && message.ask.edits[0]
        if (tried) seen.tries.push(tried.value)
        // The worker answers one question after the other.
        this.#last = this.#last.then(async () => {
          if (message.ask?.type === 'try' && !tried && seen.back) await new Promise((done) => setTimeout(done, seen.back))
          if (tried && ms) await new Promise((done) => setTimeout(done, ms))
          if (!tried || !seen.refuse) return super.postMessage(message)
          // What was tried before is gone, unless it is kept.
          if (!seen.refuse.kept) super.postMessage({ id: -1, ask: { type: 'try', edits: [] } })
          this.dispatchEvent(new MessageEvent('message', { data: { id: message.id, answer: { cannot: 'This change could not be worked out here. Your file is not changed.', ...seen.refuse } } }))
        })
      }
    }
  }, ms)
const tries = (page: Page) => page.evaluate(() => (window as unknown as { tries: number[] }).tries)
const refuse = (page: Page, how: { kept?: true } | undefined) => page.evaluate((how) => ((window as unknown as { refuse?: object }).refuse = how), how)

test('a slider moved quickly in a slow file ends at its last place, and the page stays usable', async ({ page }) => {
  await slowTries(page, 700)
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await expect(effects(page)).toHaveCount(1)
  await slider(page).focus()
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight')
  await expect(box(page)).toHaveValue('150')
  await expect(panel(page).getByText('Working it out')).toBeVisible()
  // Meanwhile another page can be opened.
  await inRail(page, 'Worth checking')
  await expect(title(page, 'Worth checking')).toBeVisible()
  await expect(bar(page)).toContainText('Trying: Price per cup 150.')
  await expect(bar(page)).toContainText('Working it out')
  await inRail(page, 'Results')
  await expect(results(page)).toHaveText(['Profit, Year 1was 480,000 2,100,000'])
  await expect(bar(page)).not.toContainText('Working it out')
  // The first one and the last one, and none of those between that waited. Opening a page asks for the last one's results
  // again, unless that try had not begun yet.
  const asked = await tries(page)
  expect([...new Set(asked)]).toEqual([122, 150])
  expect(asked.length).toBeLessThanOrEqual(4)
})

test('a refused try says why, and shows what is still tried', async ({ page }) => {
  await slowTries(page, 0)
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await button(page, 'More').click()
  await expect(effects(page)).toContainText(['588,000'])
  const why = panel(page).getByText('This change could not be worked out here. Your file is not changed.')
  await refuse(page, { kept: true })
  await button(page, 'More').click()
  await expect(why).toBeVisible()
  // The reason says it already.
  await expect(panel(page).locator('.try').getByText('Your file is not changed.')).toHaveCount(1)
  await expect(box(page)).toHaveValue('122')
  await expect(effects(page)).toContainText(['588,000'])
  await refuse(page, {})
  await button(page, 'More').click()
  await expect(box(page)).toHaveValue('120')
  await expect(why).toBeVisible()
  await expect(effects(page)).toHaveText(['Profit, Year 1480,000'])
  await expect(at(page, 2, 2)).toHaveText('120')
  await refuse(page, undefined)
  await button(page, 'More').click()
  await expect(effects(page)).toContainText(['588,000'])
  await expect(why).toHaveCount(0)
})

test('another file ends the try, also one opened while a try is worked out', async ({ page }) => {
  await slowTries(page, 400)
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await button(page, 'More').click()
  await choose(page, cafe('other.xlsx'))
  await expect(title(page, 'other.xlsx')).toBeVisible()
  await page.waitForTimeout(800)
  await expect(bar(page)).toHaveCount(0)
  await expect(results(page)).toHaveText(['Profit, Year 1480,000'])
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await expect(box(page)).toHaveValue('120')
  // The same file opened again is as it was, too.
  await button(page, 'More').click()
  await expect(effects(page)).toContainText(['588,000'])
  await choose(page, cafe('other.xlsx'))
  await expect(title(page, 'other.xlsx')).toBeVisible()
  await expect(results(page)).toHaveText(['Profit, Year 1480,000'])
  await expect(bar(page)).toHaveCount(0)
})

for (const width of [1440, 1024, 375])
  for (const scheme of ['light', 'dark'] as const)
    test(`trying is sound at ${width} px, ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      // Names and numbers as long as they come.
      const long = 'The yearly cost of everything we buy for the kitchen and the bar in both places'
      const cells: Record<string, FixtureCell> = { A1: text(long), B1: n(123456789), A2: text(`${long}, with tax`), B2: f('B1*1.1', 135802467.9), A3: text('Next'), B3: f('B2+1', 135802468.9) }
      await open(page, book('long.xlsx', [{ name: 'S', cells }], styles))
      await cell(page, 'S', 1, 2, long)
      await button(page, 'More').click()
      await expect(effects(page)).toContainText(['was'])
      await sound(page)
      await openSheet(page, 'S')
      await expect(at(page, 3, 2)).toHaveText('was 135,802,469 136,400,001')
      // Neither number is cut.
      expect(await at(page, 3, 2).evaluate((e) => [...e.children].every((c) => c.scrollWidth <= c.clientWidth + 1 && c.getBoundingClientRect().bottom <= e.getBoundingClientRect().bottom))).toBe(true)
      await sound(page)
      await inRail(page, 'Results')
      await expect(bar(page)).toBeVisible()
      await sound(page)
      await choose(page, states())
      await expect(title(page, 'states.xlsx')).toBeVisible()
    })

test('typing the number as its cell shows it tries that number', async ({ page }) => {
  const percent = { ...styles, parts: { 'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs><xf numFmtId="0"/><xf numFmtId="9"/></cellXfs></styleSheet>` } }
  await open(page, book('rate.xlsx', [{ name: 'S', cells: { A1: text('Rate'), B1: n(0.065), A2: text('Fee'), B2: { formula: 'B1*1000', value: 65 } } }], percent))
  await cell(page, 'S', 1, 2, 'Rate')
  await expect(box(page)).toHaveValue('7%')
  await box(page).selectText()
  await page.keyboard.type('7%')
  await box(page).press('Enter')
  await expect(effects(page)).toHaveText(['Feewas 65 70'])
  await button(page, 'Put it back').click()
  await expect(effects(page)).toHaveText(['Fee65'])
  await box(page).fill('6.5')
  await box(page).press('Enter')
  await expect(box(page)).toHaveValue('7%')
  await expect(button(page, 'Put it back')).toHaveCount(0)
})

test('until the numbers have followed, the page says that everything is being put back', async ({ page }) => {
  await slowTries(page, 0)
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await expect(effects(page)).toHaveCount(1)
  await button(page, 'More').click()
  await expect(effects(page)).toContainText(['was'])
  await page.evaluate(() => ((window as unknown as { back: number }).back = 1500))
  const words = page.getByText('Putting everything back')
  await button(page, 'Put it back').click()
  await expect(panel(page).getByText('Putting everything back')).toBeVisible()
  await expect(effects(page)).toContainText(['was'])
  await expect(effects(page)).toHaveText(['Profit, Year 1480,000'])
  await expect(words).toHaveCount(0)

  await button(page, 'More').click()
  await expect(effects(page)).toContainText(['was'])
  await inRail(page, 'Results')
  await button(page, 'Put everything back').click()
  await expect(bar(page)).toContainText('Putting everything back')
  await expect(results(page).first()).toContainText('was')
  await expect(button(page, 'Put everything back')).toHaveCount(0)
  await sound(page)
  await expect(results(page).first()).toHaveText('Profit, Year 1480,000')
  await expect(bar(page)).toHaveCount(0)
})

test('one of two numbers put back in a slow file says so too', async ({ page }) => {
  await slowTries(page, 900)
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await button(page, 'More').click()
  await cell(page, 'Assumptions', 3, 2, 'Cups per year')
  await button(page, 'More').click()
  await expect(panel(page).locator('.now strong')).toContainText('was')
  await button(page, 'Put it back').click()
  await expect(panel(page).getByText('Putting it back')).toBeVisible()
  await expect(panel(page).locator('.now strong')).toHaveText('54,000')
  await expect(panel(page).getByText('Putting it back')).toHaveCount(0)
})

const STOPPED = 'Something went wrong, so this file has to be opened again. Your file is not changed.'
const CHANGED = 'This file was changed, moved or deleted since you opened it. Open it again to see it as it is now.'

/** Lets a test end the worker as a browser does that has no memory left. */
const mortal = (page: Page) =>
  page.addInitScript(() => {
    const seen = window as unknown as { stop: () => void }
    window.Worker = class extends Worker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args)
        seen.stop = () => {
          this.terminate()
          this.onerror!(new ErrorEvent('error'))
        }
      }
    }
  })
const stop = (page: Page) => page.evaluate(() => (window as unknown as { stop: () => void }).stop())

test('when the worker stops during a try, no tried number stays and one button opens the file again', async ({ page }) => {
  await mortal(page)
  await open(page, cafe())
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await button(page, 'More').click()
  await expect(effects(page)).toContainText(['588,000'])
  // Written before it stopped, so it is kept.
  await panel(page).locator('summary').filter({ hasText: 'Add a note' }).click()
  await panel(page).getByRole('textbox', { name: 'Your note about this number' }).fill('Ask Ann')
  await stop(page)
  await expect(page.getByRole('status').filter({ hasText: STOPPED })).toBeVisible()
  await expect(page.getByText(/588,000|122/)).toHaveCount(0)
  await expect(page.locator('del')).toHaveCount(0)
  // Nothing can be given that would not be kept.
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await sound(page)
  await button(page, 'Open it again').click()
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await expect(results(page).first()).toContainText('480,000')
  await expect(page.locator('del')).toHaveCount(0)
  await expect(bar(page)).toHaveCount(0)
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await expect(panel(page).getByRole('textbox', { name: 'Your note about this number' })).toHaveValue('Ask Ann')
  await button(page, 'More').click()
  await expect(effects(page)).toContainText(['588,000'])
})

test('a file saved again while it is open here says so at the next try', async ({ page }, info) => {
  const path = info.outputPath('cafe.xlsx')
  writeFileSync(path, cafe().buffer)
  await mortal(page)
  await page.goto('/')
  await page.getByLabel('Choose a file').setInputFiles(path)
  await expect(title(page, 'cafe.xlsx')).toBeVisible()
  await cell(page, 'Assumptions', 2, 2, 'Price per cup')
  await expect(controls(page)).toBeVisible()
  const other = book('cafe.xlsx', [{ name: 'Assumptions', cells: { A1: text('Another'), B1: n(3) } }])
  // The time of the file has to differ too.
  await page.waitForTimeout(1200)
  writeFileSync(path, other.buffer)
  await button(page, 'More').click()
  await expect(panel(page).getByText(CHANGED)).toBeVisible()
  await expect(box(page)).toHaveValue('120')
  await expect(page.locator('del')).toHaveCount(0)
  await stop(page)
  await button(page, 'Open it again').click()
  // Chromium refuses the file that was chosen then. Firefox opens it as it is now.
  await expect(page.getByText(CHANGED).or(page.getByRole('region', { name: 'Results' })).or(title(page, 'cafe.xlsx'))).toBeVisible()
  await expect(page.getByText('480,000')).toHaveCount(0)
})
