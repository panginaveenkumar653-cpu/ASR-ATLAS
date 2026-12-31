// The built website in Microsoft Edge, with invented villages.
import { expect, test, type Page } from '@playwright/test'
import { nearbyOf, serveAtlas, type Item } from './fakeAtlas'
import { expectGraphEqualsList } from './villageChecks'

const place = (id: string, layer: string, at: [number, number] | null): Item => ({
  layer, id, name: `SAMPLE ${id}`, type: 'Sample type', villages: ['SAMPLE village'], gp: 'SAMPLE GP', mandal: 'SAMPLE mandal', mandalId: 'm0', status: layer === 'habitations' ? null : 'Halted',
  sourceStatus: 'Work stopped', access: layer === 'habitations' ? 'Suspected unconnected' : null, workId: layer === 'habitations' ? null : id, department: 'd1', at,
})
const section = (page: Page, name: string | RegExp) => page.getByRole('region', { name, exact: true })
const works = (page: Page) => section(page, 'Works').getByRole('list', { name: 'Works' }).getByRole('listitem')

test('22 random villages in all 11 mandals: the graph equals the list at 1, 3, 5 and 10 km', async ({ browser }) => {
  test.setTimeout(240_000)
  const checked: number[][] = []
  await Promise.all([0, 1, 2, 3].map(async (tab) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    const items = await serveAtlas(page, { size: 1100 })
    for (let turn = tab; turn < 22; turn += 4) {
      const choices = items.filter((item) => item.layer === 'habitations' && item.mandalId === `m${turn % 11}` && item.at)
      const village = choices[Math.floor(Math.random() * choices.length)]
      if (!village) throw new Error('No village')
      await page.goto(`/habitations/${village.id}`)
      const totals = await expectGraphEqualsList(page)
      expect(totals, village.id).toEqual([1, 3, 5, 10].map((km) => nearbyOf(items, village, km).found.length))
      checked.push(totals)
    }
    await context.close()
  }))
  expect(checked).toHaveLength(22)
  expect(checked.flat()).toContain(0)
  expect(Math.max(...checked.flat())).toBeGreaterThan(30)
})

test('distance: graph, list and map change together, and Back and reload keep it', async ({ page }) => {
  await serveAtlas(page, { items: [place('H1', 'habitations', [0.1, 0.1]), place('W1', 'structures', [0.105, 0.1]), place('W2', 'structures', [0.17, 0.1])] })
  await page.goto('/habitations/H1?km=1')
  const scale = page.locator('.maplibregl-ctrl-scale')
  await expect(works(page)).toHaveCount(1)
  await expect(page.locator('[data-part=halted]')).toHaveAttribute('title', 'Halted: 1')
  await expect(scale).toHaveText(/^\d+\sm$/)
  await page.getByRole('radio', { name: '10 km', exact: true }).check()
  await expect(works(page)).toHaveCount(2)
  await expect(page.locator('[data-part=halted]')).toHaveAttribute('title', 'Halted: 2')
  await expect(scale).toHaveText(/^\d+\skm$/)
  await page.reload()
  await expect(works(page)).toHaveCount(2)
  await page.goBack()
  await expect(works(page)).toHaveCount(1)
})

test('a village with no works, and one with no location', async ({ page }) => {
  await serveAtlas(page, { items: [place('H1', 'habitations', [0.1, 0.1]), place('H2', 'habitations', null)] })
  await page.goto('/habitations/H1')
  await expect(section(page, 'Works')).toContainText('No works or buildings are recorded within this distance.')
  await expect(section(page, 'Nearest facilities')).toContainText('Police stationNone recorded')
  await page.goto('/habitations/H2')
  await expect(page.getByText('This village has no recorded location')).toBeVisible()
})

test('each part fails and retries by itself', async ({ page }) => {
  await serveAtlas(page, { size: 1100 })
  let isDown = true
  await page.route('**/nearby?**', (route) => (isDown ? route.fulfill({ status: 500, json: { code: 'x', message: 'x', requestId: 'r-1' } }) : route.fallback()))
  await page.goto('/habitations/H1')
  await expect(section(page, 'Works').getByRole('alert')).toBeVisible()
  await expect(section(page, 'Road access')).toContainText('Doli status')
  await expect(section(page, 'Nearest facilities')).toContainText('SAMPLE school')
  await expect(section(page, 'Engineer visits and photos')).toContainText('SAMPLE visit note')
  isDown = false
  await section(page, 'Works').getByRole('button', { name: 'Retry' }).click()
  await expect(section(page, 'Works').getByTestId('works-total')).toBeVisible()
  await expect(section(page, 'Who is in charge').getByRole('alert')).toHaveCount(0)
})

test('the panel beside the atlas map shows the same, and nearest villages open there', async ({ page }) => {
  await serveAtlas(page, { size: 1100 })
  await page.goto('/?selected=habitations%3AH1')
  await expectGraphEqualsList(page)
  await section(page, 'Nearest facilities').getByRole('button', { name: /school on the map/i }).click()
  await expect(page.locator('.maplibregl-popup')).toContainText('SAMPLE school')
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/panel.png' })
  const next = section(page, 'Nearest villages').getByRole('link').first()
  const name = await next.innerText()
  await next.click()
  await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible()
  await expect(page).toHaveURL(/km=10/)
})

test('a click on a work on the map marks it in the list', async ({ page }) => {
  await serveAtlas(page, { items: [place('H1', 'habitations', [0.1, 0.1]), place('H2', 'habitations', [0.13, 0.13]), place('W1', 'structures', [0.11, 0.1])] })
  await page.goto('/habitations/H1')
  await section(page, 'Works').getByRole('button', { name: 'Show SAMPLE W1 on the map' }).click()
  await page.waitForTimeout(900)
  const box = await page.getByRole('region', { name: /^Map/ }).boundingBox()
  if (!box) throw new Error('No map')
  await page.mouse.click(box.x + (box.width - 20) / 2, box.y + (box.height - 15) / 2)
  await expect(works(page).locator('.border-l-4')).toContainText('SAMPLE W1')
})

test('looks right on a laptop and at 360 px, and prints on A4', async ({ page }) => {
  await serveAtlas(page, { size: 1100 })
  await page.addInitScript(() => { window.print = () => { document.title = `printed ${document.title}` } })
  await page.goto('/habitations/H1?km=10')
  await expect(page.getByRole('button', { name: 'Export as PDF' })).toBeEnabled()
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/laptop.png', fullPage: true })
  await page.getByRole('button', { name: 'Export as PDF' }).click()
  await expect(page).toHaveTitle(/^printed SAMPLE habitations 1/)
  await expect(page.locator('img[alt^="Map around"]')).toHaveAttribute('src', /^data:image\/png/)
  const picture = await page.locator('img[alt^="Map around"]').getAttribute('src')
  await page.emulateMedia({ media: 'print' })
  // The only ones left are the names and counts under the graph.
  await expect(page.getByRole('button')).toHaveCount(await page.getByRole('list', { name: 'Count by status' }).getByRole('button').count())
  await expect(page.getByText(/Data release: sample-1 · Data cut-off/)).toBeVisible()
  const total = Number(((await section(page, 'Works').getByTestId('works-total').innerText()).match(/\d+/) ?? [])[0])
  expect(await works(page).count()).toBe(total)
  await page.pdf({ path: 'test-results/village.pdf', preferCSSPageSize: true, printBackground: true })
  expect(await page.locator('img[alt^="Map around"]').getAttribute('src'), 'the whole circle, not a retake of the hidden map').toBe(picture)
  await page.emulateMedia({ media: 'screen' })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.screenshot({ path: 'test-results/phone.png', fullPage: true })
})
