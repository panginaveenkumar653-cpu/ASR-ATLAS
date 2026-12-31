// Proposals, road damage and data quality, on the built website in Microsoft Edge. Everything is invented.
import { expect, test, type Page } from '@playwright/test'
import { serveAtlas } from './fakeAtlas'
import { makeDamage, makeFieldServer, serveField } from './fakeField'
import { serveWork } from './fakeWork'

const picture = { name: 'SAMPLE.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgo=', 'base64') }
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()?.width)
async function start(page: Page, size = 20) {
  const items = await serveAtlas(page, { size })
  const server = makeFieldServer()
  await serveField(page, server, items)
  return { items, server }
}

test('a duplicate village is caught before it is saved', async ({ page, context }) => {
  const { items, server } = await start(page)
  const [village] = items
  if (!village?.at) throw new Error('No village')
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: village.at[0] + 0.001, latitude: village.at[1], accuracy: 9 })
  await page.goto('/proposals')
  await page.getByRole('button', { name: 'Propose a habitation' }).click()
  await page.getByLabel('Name of the habitation').fill('SAMPLE habitation zero')
  await page.getByLabel('Mandal', { exact: true }).selectOption('m0')
  await page.getByLabel('Gram panchayat').selectOption('gm0')
  await page.getByLabel('Reason for this proposal').fill('SAMPLE not in the list')
  await page.getByRole('button', { name: /device’s location/ }).click()
  await expect(page.getByText('This device’s location, within 9 m')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save proposal' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Check for duplicates' }).click()
  const duplicates = page.getByRole('list', { name: 'Possible duplicates' })
  await expect(duplicates).toContainText('SAMPLE habitations 0')
  await expect(duplicates).toContainText('111 m away')
  await expect(page.getByRole('button', { name: 'Save proposal' })).toBeDisabled()
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/proposal-duplicate.png', fullPage: true })
  await duplicates.getByLabel('Same as this').first().check()
  await expect(page.getByText('no new proposal is saved')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save proposal' })).toHaveCount(0)
  expect(server.proposals).toHaveLength(0)
})

test('an unapproved proposal changes no total; approving it adds one', async ({ page }) => {
  const { items, server } = await start(page)
  const total = async () => { await page.goto('/'); const text = await page.getByTestId('count').first().textContent(); return Number(/^\d+/.exec(text ?? '')?.[0]) }
  expect(await total()).toBe(60)
  await page.goto('/proposals')
  await page.getByRole('button', { name: 'Propose a habitation' }).click()
  await page.getByLabel('Name of the habitation').fill('SAMPLE hamlet')
  await page.getByLabel('Mandal', { exact: true }).selectOption('m0')
  await page.getByLabel('Gram panchayat').selectOption('gm0')
  await page.getByLabel('Reason for this proposal').fill('SAMPLE reason')
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await page.waitForTimeout(900) // the map moves to the mandal
  await page.locator('canvas.maplibregl-canvas').click({ position: { x: 60, y: 260 } })
  await expect(page.getByText('Point placed on the map')).toBeVisible()
  await page.getByRole('button', { name: 'Use the middle of the map' }).click() // the keyboard's way
  await page.locator('canvas.maplibregl-canvas').click({ position: { x: 60, y: 260 } })
  await page.getByRole('button', { name: 'Check for duplicates' }).click()
  await expect(page.getByText('No possible duplicate was found')).toBeVisible()
  await page.getByRole('button', { name: 'Save proposal' }).click()
  await expect(page.getByText('Waiting for an officer. Not in official counts.')).toBeVisible()
  expect(server.proposals).toHaveLength(1)
  expect(await total()).toBe(60)

  await page.goto('/proposals')
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByLabel('Note').fill('SAMPLE visited')
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText(/Approved by SAMPLE officer/)).toBeVisible()
  expect(items).toHaveLength(61)
  expect(await total()).toBe(61)
})

test('road damage: placed on the line, shown on the work file and the map, repaired, and checked by another officer', async ({ page }) => {
  const { server } = await start(page)
  await serveWork(page)
  await page.route(/\/api\/v1\/search/, (route) => route.fulfill({ json: { items: [{ kind: 'road', id: 'R1', workId: 'W1', name: 'SAMPLE shared road', type: 'BT', villages: [], gp: null, mandal: null, status: null, sourceStatus: null, access: null }] } }))
  await page.goto('/damage')
  await page.getByRole('button', { name: 'Record damage' }).click()
  await page.getByLabel('Search the road').fill('shared')
  await page.getByRole('listbox').getByRole('option').first().click()
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await page.waitForTimeout(900)
  const map = await page.locator('canvas.maplibregl-canvas').boundingBox()
  if (!map) throw new Error('No map')
  await page.mouse.click(map.x + map.width / 2, map.y + map.height * 0.7)
  await page.mouse.click(map.x + map.width / 2, map.y + map.height * 0.4)
  await expect(page.getByText('Both ends are placed')).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/damage-form.png', fullPage: true })
  await page.getByLabel('What is damaged?').fill('SAMPLE broken culvert')
  await page.getByLabel('Passability').selectOption('light')
  await page.getByLabel('Who must repair it?').selectOption('o1')
  await page.getByLabel('Deadline').fill('2099-01-10')
  await page.getByLabel('Photos of the damage').setInputFiles(picture)
  await expect(page.getByRole('list', { name: 'Photos sent' })).toContainText('SAMPLE.png')
  await page.getByRole('button', { name: 'Save damage record' }).click()
  await expect(page.getByRole('list', { name: 'Damage records' })).toContainText('SAMPLE broken culvert')
  // Both ends lie on the invented road, whose points are x = 0.1 + (y - 0.11) / 2 and back.
  const { from, to } = server.posts.at(-1)?.body as Record<'from' | 'to', { latitude: number; longitude: number }>
  for (const { latitude, longitude } of [from, to]) expect(Math.abs(longitude - (0.105 - Math.abs(latitude - 0.12) / 2))).toBeLessThan(1e-6)

  await page.goto('/works/W1')
  await expect(page.getByRole('region', { name: 'Open road damage' })).toContainText('SAMPLE broken culvert')
  await page.waitForTimeout(900)
  await page.getByRole('region', { name: 'Identity and location' }).screenshot({ path: 'test-results/damage-work-map.png' })
  await page.goto('/')
  await expect(page.getByText('Open road damage: 1')).toBeVisible()

  await page.goto('/damage')
  await page.getByRole('button', { name: 'Record a repair' }).click()
  await page.getByLabel('What was repaired?').fill('SAMPLE new pipe')
  await expect(page.getByRole('button', { name: 'Save repair' })).toBeDisabled() // no photo yet
  await page.getByLabel(/Photos of the repair/).setInputFiles(picture)
  await page.getByRole('button', { name: 'Save repair' }).click()
  await expect(page.getByText('You repaired this, so another officer must check it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm the repair' })).toHaveCount(0)

  server.user.id = 'u2'
  await page.reload()
  await page.getByRole('button', { name: 'Confirm the repair' }).click()
  await page.getByLabel('What did you check?').fill('SAMPLE seen on site')
  await page.getByRole('button', { name: 'Confirm the repair' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm the repair' }).click()
  await expect(page.getByText('No records')).toBeVisible()
  await page.getByLabel('Show', { exact: true }).selectOption('closed')
  await expect(page.getByText(/Check passed by SAMPLE checker/)).toBeVisible()
})

test('every data-quality count equals its list and its export, also after a decision', async ({ page }) => {
  const { server } = await start(page)
  server.user.role = 'DISTRICT_OFFICER'
  await page.goto('/data-quality')
  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveCount(6)
  async function compare() {
    for (const tab of await tabs.all()) {
      await tab.click()
      const count = Number(/(\d+)$/.exec(await tab.textContent() ?? '')?.[1])
      await expect(page.getByTestId('list-total')).toHaveText(`${count} ${count === 1 ? 'record' : 'records'}`)
      if (count === 0) continue
      await expect(page.getByRole('tabpanel').locator('ul[aria-label] > li')).toHaveCount(count)
      await page.getByRole('button', { name: 'Export (CSV)' }).click()
      await expect(page.getByText(`Exported ${count} records`)).toBeVisible()
    }
  }
  await compare()
  await page.getByRole('tab', { name: /not matched/ }).click()
  await expect(page.getByText('Suggested only, not linked.')).toBeVisible()
  await page.screenshot({ path: 'test-results/quality-laptop.png', fullPage: true })
  await page.getByRole('button', { name: 'Confirm the link' }).click()
  await page.getByLabel('Reason').fill('SAMPLE site map')
  await page.getByRole('button', { name: 'Confirm the link' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm the link' }).click()
  await expect(page.getByRole('tab', { name: 'Works not matched to a village: 1' })).toBeVisible()
  await compare()
  await page.getByRole('tab', { name: /not matched/ }).click()
  await page.getByRole('button', { name: 'Decided', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Decisions' })).toContainText('New value: H5. Reason: SAMPLE site map')
})

test('all three pages fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const { server } = await start(page)
  server.damage.push(makeDamage())
  await page.goto('/proposals')
  await page.getByRole('button', { name: 'Propose a habitation' }).click()
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await noSideScroll(page)
  await page.goto('/damage')
  await expect(page.getByText('SAMPLE washed out edge')).toBeVisible()
  await page.screenshot({ path: 'test-results/damage-phone.png', fullPage: true })
  await page.getByRole('button', { name: 'Record damage' }).click()
  await noSideScroll(page)
  server.user.role = 'DISTRICT_OFFICER'
  await page.goto('/data-quality?check=duplicate-lines')
  await expect(page.getByText(/not added twice until officials confirm/)).toBeVisible()
  await page.screenshot({ path: 'test-results/quality-phone.png', fullPage: true })
  await noSideScroll(page)
})
