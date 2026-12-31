// The built website in Microsoft Edge, with the small API of dashboardServer.ts and a real Socket.IO connection.
import { randomUUID } from 'node:crypto'
import { expect, test, type BrowserContext } from '@playwright/test'
import { expectNumberOpensItsList, expectQueuesEqual } from './queueChecks'

const enter = (context: BrowserContext, area: 'A' | 'B', run: string = randomUUID()) =>
  context.addCookies(Object.entries({ area, run }).map(([name, value]) => ({ name, value, url: 'http://localhost:5199', httpOnly: true })))

test('each of the six numbers equals its list and its export, with and without filters', async ({ page, context }) => {
  test.setTimeout(90_000)
  await enter(context, 'B')
  const all = await expectQueuesEqual(page, '/dashboard')
  const some = await expectQueuesEqual(page, '/dashboard?mandal=m6&department=d1')
  expect(all['Unpaid certified bills']).toBeGreaterThan(some['Unpaid certified bills'] ?? Infinity)
  await expect(page).toHaveURL(/mandal=m6&department=d1&list=awaiting-handover/)
})

test('status and mandal numbers open their exact records and keep the filter', async ({ page, context }) => {
  await enter(context, 'A')
  for (const name of [/^Halted: /, /^All works: /, /^SAMPLE mandal 3, all works: /, /^SAMPLE mandal 3, unpaid certified bills: /, /^SAMPLE mandal 0, missing reports: /]) {
    await page.goto('/dashboard?department=d2')
    await expectNumberOpensItsList(page, name)
    await expect(page).toHaveURL(/department=d2/)
  }
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
})

test('accepting a report in a second browser updates this page without a reload, and not another area', async ({ browser }) => {
  const run = randomUUID()
  const [officer, reviewer, other] = await Promise.all(['A', 'A', 'B'].map(async (area) => {
    const context = await browser.newContext()
    await enter(context, area as 'A' | 'B', run)
    const page = await context.newPage()
    await page.goto('/dashboard')
    await expect(page.getByText('Live', { exact: true })).toBeVisible()
    return page
  }))
  if (!officer || !reviewer || !other) throw new Error('No pages')
  const queue = officer.getByRole('link', { name: /^Missing reports: / })
  const mandal = officer.getByRole('link', { name: /^SAMPLE mandal 0, missing reports: / })
  const [before, mandalBefore] = [Number(await queue.innerText()), Number(await mandal.innerText())]
  await officer.evaluate(() => { document.body.dataset.notReloaded = 'yes' })
  let otherAsked = 0
  other.on('request', (request) => { if (request.url().includes('/dashboard/')) otherAsked += 1 })

  expect(await reviewer.evaluate(async () => (await fetch('/api/v1/reviews/W0-2026-12-10/decision', { method: 'POST' })).status)).toBe(200)
  await expect(queue).toHaveText(String(before - 1))
  await expect(mandal).toHaveText(String(mandalBefore - 1))
  await expect(reviewer.getByRole('link', { name: /^Missing reports: / })).toHaveText(String(before - 1))
  expect(await officer.evaluate(() => document.body.dataset.notReloaded)).toBe('yes')
  expect(otherAsked).toBe(0)
  await Promise.all([officer, reviewer, other].map((page) => page.context().close()))
})

test('an officer sees only the records of their own area', async ({ browser }) => {
  const seen = await Promise.all((['A', 'B'] as const).map(async (area) => {
    const context = await browser.newContext()
    await enter(context, area)
    const page = await context.newPage()
    await page.goto('/dashboard')
    const table = page.getByRole('region', { name: 'Works and queues in each mandal' })
    await expect(table).toBeVisible()
    const mandals = await table.locator('tbody strong').allInnerTexts()
    await expect(page.getByText(`Area: SAMPLE area ${area}`)).toBeVisible()
    await context.close()
    return mandals
  }))
  expect(seen).toEqual([[0, 1, 2, 3, 4], [5, 6, 7, 8, 9, 10]].map((numbers) => numbers.map((number) => `SAMPLE mandal ${number}`)))
})

test('without a live connection it says so, and asks again when the window gets focus', async ({ page, context }) => {
  await enter(context, 'A')
  await page.route('**/socket.io/**', (route) => route.abort())
  await page.goto('/dashboard')
  await expect(page.getByText(/^Reconnecting, last updated \d+ \w+ \d{4}, \d+:\d\d [ap]m$/)).toBeVisible()
  const asked = page.waitForRequest('**/dashboard/queues')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await asked
})

test('looks right on a laptop and at 360 px', async ({ page, context }) => {
  await enter(context, 'B')
  await page.goto('/dashboard')
  await expect(page.getByText('Live', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/dashboard-laptop.png', fullPage: true })
  await page.getByRole('link', { name: /^Missing reports: / }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Missing reports' })).toBeFocused()
  await page.screenshot({ path: 'test-results/dashboard-list.png' })
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await page.screenshot({ path: 'test-results/dashboard-phone.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})
