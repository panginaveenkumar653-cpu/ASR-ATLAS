// The built website in Microsoft Edge, with one invented report.
import { expect, test, type Page } from '@playwright/test'
import { serveAtlas } from './fakeAtlas'
import { makeServer, serveReview } from './fakeReview'

const loadedPhotos = (page: Page) => page.evaluate(() => [...document.querySelectorAll('img')].filter((image) => image.naturalWidth > 0).length)
const transforms = (page: Page) => page.locator('main img').evaluateAll((images) => images.map((image) => (image as HTMLElement).style.transform))

for (const [name, width, height] of [['laptop', 1280, 800], ['phone', 360, 800]] as const) {
  test(`photos side by side and with a slider on a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await serveAtlas(page, { size: 1 })
    await serveReview(page, makeServer())
    await page.goto('/reviews/r2')
    await expect.poll(() => loadedPhotos(page)).toBe(2)
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
    await page.waitForTimeout(900)
    await page.screenshot({ path: `test-results/review-${name}.png`, fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.getByRole('button', { name: 'Slider' }).click()
    await page.getByRole('slider').fill('30')
    await expect.poll(() => loadedPhotos(page)).toBe(2)
    await page.screenshot({ path: `test-results/review-${name}-slider.png` })
  })
}

test('zoom and pan move both photos together, by button, drag and keyboard', async ({ page }) => {
  await serveAtlas(page, { size: 1 })
  await serveReview(page, makeServer())
  await page.goto('/reviews/r2')
  await expect.poll(() => loadedPhotos(page)).toBe(2)
  const same = async () => { const [a, b] = await transforms(page); expect(a).toBe(b); return a }
  const start = await same()
  await page.getByRole('button', { name: 'Make the photos larger' }).click()
  await page.getByRole('button', { name: 'Make the photos larger' }).click()
  const zoomed = await same()
  expect(zoomed).not.toBe(start)
  const box = await page.locator('main img').first().locator('..').boundingBox()
  if (!box) throw new Error('No photo')
  await page.mouse.move(box.x + 100, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x + 160, box.y + 130, { steps: 4 })
  await page.mouse.up()
  const dragged = await same()
  expect(dragged).not.toBe(zoomed)
  await page.getByRole('group', { name: /^Photos\./ }).focus()
  await page.keyboard.press('ArrowRight')
  expect(await same()).not.toBe(dragged)
  await page.getByRole('button', { name: 'Reset' }).click()
  expect(await same()).toBe(start)
})

test('an expired link is renewed once; if that fails too, the reader can retry', async ({ page }) => {
  const server = makeServer()
  server.expired.add('front-now') // every link of this photo is refused
  await serveAtlas(page, { size: 1 })
  await serveReview(page, server)
  await page.goto('/reviews/r2')
  await expect(page.getByText('Photo not available')).toBeVisible()
  await page.waitForTimeout(500)
  expect(server.links.filter((id) => id === 'front-now')).toHaveLength(2)
  server.expired.clear()
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => loadedPhotos(page)).toBe(2)

  server.links.length = 0
  for (const id of ['front-now', 'front-old']) server.expired.add(`/signed/${id}/1`) // only the first link given out is refused
  await page.reload()
  await expect.poll(() => loadedPhotos(page)).toBe(2)
  expect(server.links).toHaveLength(3) // two photos, one renewed
})

test('two officers decide: the second sees the first decision and does not replace it', async ({ page, browser }) => {
  const server = makeServer()
  const second = await (await browser.newContext({ baseURL: 'http://localhost:5199' })).newPage()
  for (const [each, officer] of [[page, 'SAMPLE AE one'], [second, 'SAMPLE AE two']] as const) {
    await serveAtlas(each, { size: 1 })
    await serveReview(each, server, officer)
    await each.goto('/reviews/r2')
    await expect(each.getByRole('button', { name: 'Accept report' })).toBeVisible()
  }
  await second.getByRole('button', { name: 'Accept report' }).click()
  await page.getByRole('button', { name: 'Return report' }).click()
  await page.getByLabel(/^Reason/).fill('SAMPLE take the back photo')
  await page.getByLabel('Deadline').fill('2099-01-10')
  await page.getByRole('button', { name: 'Return report' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Return report' }).click()
  await expect(page.getByRole('region', { name: 'Decision' })).toContainText('Returned by SAMPLE AE one')

  await second.getByRole('dialog').getByRole('button', { name: 'Accept report' }).click()
  const decision = second.getByRole('region', { name: 'Decision' })
  await expect(decision.getByRole('alert')).toContainText('Your decision was not saved')
  await expect(decision).toContainText('Returned by SAMPLE AE one')
  await expect(decision).toContainText('SAMPLE take the back photo')
  await expect(second.getByRole('button', { name: 'Accept report' })).toHaveCount(0)
  expect(server.posts).toHaveLength(2)
})
