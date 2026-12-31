// The built website in Microsoft Edge, with an invented atlas.
import { expect, test, type Page } from '@playwright/test'
import { serveAtlas } from './fakeAtlas'
import { expectSameTotals } from './totals'

const map = (page: Page) => page.getByRole('region', { name: /^Map/ })
const loaded = async (page: Page) => {
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await expect(page.getByText(/Loading records on the map/)).toHaveCount(0)
  await page.waitForTimeout(900) // the camera moves for 600 ms
}

test('map summary, list, count and export totals agree for no filter, a mandal, a status and a department', async ({ page }) => {
  const items = await serveAtlas(page)
  await page.goto('/')
  expect(await expectSameTotals(page)).toBe(items.length)
  for (const [label, value, matches] of [
    ['Mandal', 'm3', items.filter((item) => item.mandalId === 'm3')],
    ['Status', 'Halted', items.filter((item) => item.status === 'Halted')],
    ['Department', 'd2', items.filter((item) => item.department === 'd2')],
  ] as const) {
    await page.goto('/')
    await page.getByLabel(label, { exact: true }).selectOption(value)
    await expect(page.locator('[data-testid=count]:visible')).toContainText(`${matches.length} records`)
    expect(await expectSameTotals(page), label).toBe(matches.length)
  }
})

test('reload and Back keep the filters and layers', async ({ page }) => {
  await serveAtlas(page)
  await page.goto('/')
  await page.getByLabel('Mandal', { exact: true }).selectOption('m2')
  await page.getByLabel('Status', { exact: true }).selectOption('Halted')
  await page.getByRole('checkbox', { name: 'Structures' }).uncheck()
  await expect(page).toHaveURL(/mandal=m2&status=Halted&layers=habitations%2Croads/)
  await page.reload()
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('Halted')
  await expect(page.getByRole('checkbox', { name: 'Structures' })).not.toBeChecked()
  await page.goBack()
  await expect(page.getByRole('checkbox', { name: 'Structures' })).toBeChecked()
  await page.goBack()
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Mandal', { exact: true })).toHaveValue('m2')
})

const place = (id: string, layer: string, at: [number, number]) => ({
  layer, id, name: `SAMPLE ${id}`, type: 'Sample type', villages: ['SAMPLE village'], gp: 'SAMPLE GP', mandal: 'SAMPLE mandal', mandalId: 'm0', status: layer === 'habitations' ? null : 'Halted',
  sourceStatus: null, access: layer === 'habitations' ? 'Unknown' : null, workId: null, department: 'd1', at,
})
const centre = async (page: Page) => {
  const box = await map(page).boundingBox()
  if (!box) throw new Error('No map')
  return { x: box.x + (290 + box.width - 50) / 2, y: box.y + (box.height - 10) / 2 } // the free part of the map, beside the legend
}

test('one record: hover shows its name and a click selects it', async ({ page }) => {
  await serveAtlas(page, { items: [place('H1', 'habitations', [0.1, 0.1])] })
  await page.goto('/')
  await loaded(page)
  const { x, y } = await centre(page)
  // A busy computer may still be drawing, so point again until the record is there.
  await expect(async () => {
    await page.mouse.move(x - 40, y)
    await page.mouse.move(x, y)
    await expect(page.locator('.maplibregl-popup')).toHaveText('SAMPLE H1', { timeout: 500 })
  }).toPass({ timeout: 15_000 })
  await page.mouse.click(x, y)
  await expect(page.getByRole('region', { name: 'Selected record' })).toContainText('SAMPLE H1')
  await expect(page).toHaveURL(/selected=habitations%3AH1/)
  await expect(page.getByText('SAMPLE base map credit')).toBeVisible()
})

test('two records at one place: a chooser opens, by mouse and keyboard', async ({ page }) => {
  await serveAtlas(page, { items: [place('H1', 'habitations', [0.1, 0.1]), place('S1', 'structures', [0.1, 0.1])] })
  await page.goto('/')
  await loaded(page)
  const { x, y } = await centre(page)
  const chooser = page.getByRole('region', { name: 'Records at this place' })
  await expect(async () => {
    await page.mouse.click(x, y)
    await expect(chooser).toContainText('2 records here', { timeout: 500 })
  }).toPass({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(chooser).toHaveCount(0)
  await page.mouse.click(x, y)
  await chooser.getByRole('button', { name: /S1/ }).click()
  await expect(page.getByRole('region', { name: 'Selected record' })).toContainText('SAMPLE S1')
})

test('if the base map fails, records on the map and the list still work', async ({ page }) => {
  await serveAtlas(page, { items: [place('H1', 'habitations', [0.1, 0.1])], baseMap: 'fails' })
  await page.goto('/')
  await expect(page.getByText(/The base map did not load/)).toBeVisible()
  await loaded(page)
  const { x, y } = await centre(page)
  await page.mouse.click(x, y)
  await expect(page.getByRole('region', { name: 'Selected record' })).toContainText('SAMPLE H1')
  expect(await expectSameTotals(page)).toBe(1)
})

test('the legend shows only the layers that are on, and the last one cannot be switched off', async ({ page }) => {
  await serveAtlas(page)
  await page.goto('/')
  const legend = page.getByRole('region', { name: 'Layers and legend' })
  await expect(legend.getByText('Suspected unconnected')).toBeVisible()
  await legend.getByRole('checkbox', { name: 'Habitations' }).uncheck()
  await expect(legend.getByText('Suspected unconnected')).toHaveCount(0)
  await legend.getByRole('checkbox', { name: 'Structures' }).uncheck()
  await expect(legend.getByRole('checkbox', { name: 'Roads' })).toBeDisabled()
  await expect(legend.getByText('Halted')).toHaveCount(1)
})

test('a village is found by name with the keyboard in under 10 seconds', async ({ page }) => {
  await serveAtlas(page)
  await page.goto('/')
  await page.getByRole('combobox', { name: /Search villages/ }).focus()
  const start = Date.now()
  await page.keyboard.type('habitations 42')
  await expect(page.getByRole('option').first()).toContainText('SAMPLE GP')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/habitations\/H42$/)
  expect(Date.now() - start).toBeLessThan(10_000)
})

test('phone: map first, the list and the record open in a sheet, with no side scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await serveAtlas(page)
  await page.goto('/')
  await loaded(page)
  const list = page.getByRole('region', { name: 'Records', exact: true })
  await expect(list).toBeHidden()
  await page.getByRole('button', { name: 'Make the list larger' }).click()
  await expect(list).toBeVisible()
  await list.getByRole('button', { name: /SAMPLE habitations 1 / }).click()
  await expect(page.getByRole('region', { name: 'Selected record' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'SAMPLE habitations 1' })).toBeFocused()
  await page.goBack()
  await expect(list).toBeVisible()
  await page.getByRole('button', { name: 'Filters' }).click()
  await expect(page.getByLabel('Mandal', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('with no filter the map moves to the records, and shows clusters as single records when they fit', async ({ page }) => {
  await serveAtlas(page, { items: [place('H1', 'habitations', [0.1, 0.1]), place('H2', 'habitations', [0.13, 0.1])] })
  await page.goto('/')
  await loaded(page)
  const box = await map(page).boundingBox()
  if (!box) throw new Error('No map')
  await page.mouse.click(box.x + 290, box.y + (box.height - 10) / 2) // the western record is at the left edge of the free part
  await expect(page.getByRole('region', { name: 'Selected record' })).toContainText('SAMPLE H1')
})
