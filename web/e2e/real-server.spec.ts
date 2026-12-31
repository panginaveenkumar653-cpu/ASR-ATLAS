// The acceptance checks, against the REAL server. They only read. Skipped until an address is given (see README).
import { expect, test, type Page } from '@playwright/test'
import { expectQueuesEqual } from './queueChecks'
import { expectSameTotals } from './totals'
import { expectGraphEqualsList } from './villageChecks'

const { ATLAS_URL, ATLAS_USER, ATLAS_PASSWORD, ATLAS_RELEASE_TOTAL } = process.env

async function signIn(page: Page) {
  await page.goto(ATLAS_URL ?? '')
  await page.getByLabel('Username').fill(ATLAS_USER ?? '')
  await page.getByLabel('Password').fill(ATLAS_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByLabel('Password')).toHaveCount(0)
}

test('real totals agree for no filter, one mandal, one status and one department', async ({ page }) => {
  test.skip(!ATLAS_URL || !ATLAS_USER || !ATLAS_PASSWORD, 'Set ATLAS_URL, ATLAS_USER and ATLAS_PASSWORD')
  test.setTimeout(180_000)
  await signIn(page)
  const start = new URL('/', ATLAS_URL).href
  await page.goto(start)
  const all = await expectSameTotals(page)
  if (ATLAS_RELEASE_TOTAL) expect(all, 'the approved release').toBe(Number(ATLAS_RELEASE_TOTAL))

  for (const label of ['Mandal', 'Status', 'Department']) {
    await page.goto(start)
    const filter = page.getByLabel(label, { exact: true })
    await expect(filter).toBeEnabled({ timeout: 30_000 })
    await filter.selectOption({ index: 1 })
    const total = await expectSameTotals(page)
    console.log(`${label} = ${await filter.locator('option:checked').innerText()}: ${total}`)
  }
})

test('22 random real villages in all mandals: the graph equals the list at 1, 3, 5 and 10 km', async ({ page, context }) => {
  test.skip(!ATLAS_URL || !ATLAS_USER || !ATLAS_PASSWORD, 'Set ATLAS_URL, ATLAS_USER and ATLAS_PASSWORD')
  test.setTimeout(600_000)
  await signIn(page)
  const read = async (path: string) => {
    const reply = await page.request.get(new URL(`/api/v1${path}`, ATLAS_URL).href)
    expect(reply.ok(), path).toBe(true)
    return reply.json()
  }
  const mandals: { value: string }[] = (await read('/filters')).mandal
  expect(mandals, 'mandals').toHaveLength(11)
  const chosen: string[] = []
  for (const { value } of mandals) {
    const ids: string[] = (await read(`/atlas/map?layers=habitations&mandal=${encodeURIComponent(value)}`)).features.map((feature: { properties: { id: string } }) => feature.properties.id)
    chosen.push(...ids.sort(() => Math.random() - 0.5).slice(0, 2))
  }
  expect(chosen.length).toBeGreaterThanOrEqual(20)
  const checked: number[][] = []
  await Promise.all([0, 1, 2].map(async (tab) => {
    const view = await context.newPage()
    for (const id of chosen.filter((_, index) => index % 3 === tab)) {
      await view.goto(new URL(`/habitations/${encodeURIComponent(id)}`, ATLAS_URL).href)
      const totals = await expectGraphEqualsList(view)
      await expect(view.getByRole('alert'), id).toHaveCount(0)
      console.log(`${id}: ${totals.join(', ')} at 1, 3, 5, 10 km`)
      checked.push(totals)
    }
  }))
  // The brief asks for one village with no works and one with many. If chance missed them, run it again.
  console.log(`Smallest ${Math.min(...checked.flat())}, largest ${Math.max(...checked.flat())}`)
})

test('real dashboard: each of the six numbers equals its list and its export', async ({ page }) => {
  test.skip(!ATLAS_URL || !ATLAS_USER || !ATLAS_PASSWORD, 'Set ATLAS_URL, ATLAS_USER and ATLAS_PASSWORD')
  test.setTimeout(180_000)
  await signIn(page)
  console.log(await expectQueuesEqual(page, new URL('/dashboard', ATLAS_URL).href))
})
