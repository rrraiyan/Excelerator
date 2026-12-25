import { expect, test, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { makeXlsx } from '../fixtures/make'

const workbook = (input: number, stored?: number) => ({
  name: 'two-sheets.xlsx',
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  buffer: Buffer.from(
    makeXlsx([
      { name: 'Inputs', cells: { B1: { value: input } } },
      { name: 'Result', cells: { B1: { formula: 'Inputs!B1*2', value: stored } } },
    ]),
  ),
})

// The plan's policy, written out here so that a weakened server policy fails.
const POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'"
// Same build, but tests/serve.mjs sends `connect-src *` here.
const OPEN_ORIGIN = 'http://127.0.0.1:4174'

/** Opens two workbooks in turn and records what the page and its worker did. */
async function openWorkbooks(page: Page, origin: string) {
  const requests: string[] = []
  const problems: string[] = []
  page.context().on('request', (r) => requests.push(r.url()))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text())
  })
  page.on('pageerror', (e) => problems.push(e.message))

  await page.goto(origin)
  const same = page.getByText('We worked out the one formula again and got the same answer as Excel.')
  const different = page.getByText('We could not confirm 1 result. You see the one from Excel.')
  const worker = page.waitForEvent('worker')
  const started = Date.now()
  await page.getByLabel('Choose a file').setInputFiles(workbook(21, 42))
  await expect(same).toBeVisible()
  const firstUseMs = Date.now() - started

  // The stored 43 is wrong, which only a calculation can tell.
  await page.getByLabel('Choose a file').setInputFiles(workbook(21, 43))
  await expect(different).toBeVisible()

  // The worker is started by a script of the page's own, and so keeps to the policy of the page.
  expect((await worker).url()).toMatch(/^blob:/)
  const script = requests.find((url) => /\/worker-[^/]*\.js$/.test(url))
  expect(script, 'the script of the worker was loaded').toBeDefined()
  const wasm = requests.find((url) => url.endsWith('.wasm'))
  expect(wasm, 'the worker loaded the engine').toBeDefined()
  const foreign = () => requests.filter((url) => new URL(url).origin !== origin)
  return { foreign, problems, worker: script!, wasm: wasm!, firstUseMs }
}

test('calculates in the worker under the content security policy', async ({ page, request, baseURL }) => {
  const run = await openWorkbooks(page, baseURL!)
  test.info().annotations.push({ type: 'first-use-ms', description: String(run.firstUseMs) })
  console.log(`${test.info().project.name}: first result after ${run.firstUseMs} ms`)

  expect(run.foreign()).toEqual([])
  expect(run.problems).toEqual([])
  for (const url of ['/', run.worker, run.wasm]) {
    expect((await request.get(url)).headers()['content-security-policy'], url).toBe(POLICY)
  }
})

test('the page itself says the same policy, for a host that sends none', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', POLICY)
})

test('says how a workbook opened, how its results compare, and why a file is refused', async ({ page }) => {
  await page.goto('/')
  const choose = (file: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]) => page.getByLabel('Choose a file').setInputFiles(file)
  await choose(workbook(21, 42))
  await expect(page.getByText('We worked out the one formula again and got the same answer as Excel.')).toBeVisible()
  await choose(workbook(21, 43))
  await expect(page.getByText('We could not confirm 1 result. You see the one from Excel.')).toBeVisible()
  await choose({ name: 'a.xlsx', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  const status = page.getByRole('status')
  await expect(status).toContainText('This is not an Excel workbook.')
  await expect(status).toContainText('Choose a file that ends in .xlsx or .xlsm.')
})

test('the app asks for nothing from another origin, even when the policy would allow it', async ({ page }) => {
  const run = await openWorkbooks(page, OPEN_ORIGIN)
  expect(run.foreign()).toEqual([])
  expect(run.problems).toEqual([])

  // Proof that a request made by a worker would have been recorded.
  const elsewhere = `${OPEN_ORIGIN.replace('127.0.0.1', 'localhost')}/`
  await page.evaluate(
    (target) =>
      new Promise((resolve) => {
        const worker = new Worker('/__probe__.js')
        worker.onmessage = resolve
        worker.postMessage(target)
      }),
    elsewhere,
  )
  await expect.poll(run.foreign).toEqual([elsewhere])
})

test('a fetch to another origin from inside a worker is blocked', async ({ page }) => {
  let hits = 0
  const other = createServer((_, res) => {
    hits++
    res.end()
  })
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`
  try {
    await page.goto('/')
    const fetchFromWorker = (target: string) =>
      page.evaluate(
        (target) =>
          new Promise<string>((resolve, reject) => {
            const worker = new Worker('/__probe__.js')
            worker.onmessage = ({ data }) => resolve(data as string)
            worker.onerror = () => reject(new Error('probe worker did not start'))
            worker.postMessage(target)
          }),
        target,
      )
    expect(await fetchFromWorker('/')).toBe('fetched')
    expect(await fetchFromWorker(url)).toBe('blocked')
    expect(hits).toBe(0)
  } finally {
    other.close()
  }
})
