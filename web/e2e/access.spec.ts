// Why a village is cut off: the hills, the road to the PHC, and the priority list. On the built website in Microsoft Edge.
import { expect, test, type Page } from '@playwright/test'
import { serveAtlas } from './fakeAtlas'
import { serveTerrain } from './fakeTerrain'

const canvas = (page: Page) => page.locator('canvas.maplibregl-canvas')
const button = (page: Page) => page.getByRole('button', { name: '3D terrain' })
/** The map only: no hover or keyboard ring on the buttons over it. */
async function picture(page: Page, path?: string) {
  await page.mouse.move(0, 0)
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  return canvas(page).screenshot(path ? { path } : {})
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()?.width)
async function openVillage(page: Page) {
  await page.goto('/?selected=habitations%3AH1')
  await expect(canvas(page)).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'SAMPLE habitations 1', exact: true })).toBeVisible()
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false') // off by default
  await page.waitForTimeout(1200)
}

test('3D: off at first, then hills, and flat again with the same view and the same village', async ({ page }) => {
  await serveAtlas(page, { size: 60 })
  await serveTerrain(page)
  await openVillage(page)
  const address = page.url()
  const flat = await picture(page, 'test-results/terrain-off.png')
  await button(page).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('3D terrain is on')).toBeAttached({ timeout: 30_000 })
  await expect(page.getByText('SAMPLE height credit').first()).toBeAttached()
  await page.waitForTimeout(500)
  const hills = await picture(page, 'test-results/terrain-on.png')
  expect(hills.equals(flat)).toBe(false)
  await page.getByRole('button', { name: 'Turn the map right' }).click()
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/terrain-turned.png' })
  await expect(page.getByRole('heading', { level: 2, name: 'SAMPLE habitations 1', exact: true })).toBeVisible()
  await button(page).click()
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'Turn the map right' })).toHaveCount(0)
  await page.waitForTimeout(1200)
  expect((await picture(page, 'test-results/terrain-off-again.png')).equals(flat), 'the same middle, zoom and north').toBe(true)
  expect(page.url()).toBe(address)
})

for (const [mode, words] of [['noFile', /The hills could not be loaded. The map is flat again/], ['noTiles', /There is no height data for this area. The map is flat again/]] as const) {
  test(`3D falls back to the flat map: ${mode}`, async ({ page }) => {
    await serveAtlas(page, { size: 60 })
    await serveTerrain(page, { mode })
    await openVillage(page)
    const flat = await picture(page)
    await button(page).click()
    await expect(page.getByText(words)).toBeVisible({ timeout: 30_000 })
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false')
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Hide', exact: true }).click()
    expect((await picture(page)).equals(flat)).toBe(true)
  })
}

test('3D with some heights missing says that flat ground there may not be flat', async ({ page }) => {
  await serveAtlas(page, { size: 60 })
  await serveTerrain(page, { mode: 'someTiles' })
  await openVillage(page)
  await button(page).click()
  await expect(page.getByText(/no height data for part of this area/)).toBeVisible({ timeout: 30_000 })
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true')
})

test('3D on a slow phone goes back to flat', async ({ page }) => {
  await serveAtlas(page, { size: 60 })
  await serveTerrain(page)
  // A phone that draws about 4 frames a second.
  await page.addInitScript(() => { const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (draw) => (('isSlow' in window) ? window.setTimeout(() => real(draw), 250) : real(draw)) })
  await openVillage(page)
  await page.evaluate(() => { Object.assign(window, { isSlow: true }) })
  await button(page).click()
  await expect(page.getByText(/This device draws the hills too slowly. The map is flat again/)).toBeVisible({ timeout: 40_000 })
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false')
})

test('the road to the PHC is drawn, and a school without a joined road says so', async ({ page }) => {
  await serveAtlas(page, { size: 60 })
  await page.goto('/habitations/H1')
  const places = page.getByRole('region', { name: 'Nearest facilities', exact: true })
  await expect(places.getByRole('listitem').filter({ hasText: 'SAMPLE school' })).toContainText('Road lines do not connect in the data')
  await expect(places.getByRole('listitem').filter({ hasText: 'SAMPLE phc' })).toContainText('By road: 6.3 km. The road starts 740 m from the village, straight line.')
  await places.getByRole('button', { name: 'Show the road to PHC on the map' }).click()
  await expect(page.locator('.maplibregl-popup')).toContainText('PHC: SAMPLE phc, 6.3 km by road')
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/road-to-phc.png' })
})

test('priority list: draft label, reasons, missing values, the filter and a phone', async ({ page }) => {
  await serveAtlas(page, { size: 60 })
  await page.goto('/access-priority')
  await expect(page.getByRole('heading', { name: 'Draft weights, not yet agreed' })).toBeVisible()
  await expect(page.getByTestId('list-total')).toHaveText('60 villages')
  await page.screenshot({ path: 'test-results/priority-laptop.png' })
  await page.getByLabel('Mandal', { exact: true }).selectOption('m3')
  await expect(page.getByTestId('list-total')).toHaveText('6 villages')
  await page.setViewportSize({ width: 360, height: 800 })
  await noSideScroll(page)
  await page.screenshot({ path: 'test-results/priority-phone.png', fullPage: true })
  await page.getByRole('link', { name: 'Show SAMPLE habitations 3 on the map' }).click()
  await expect(button(page)).toBeVisible()
  await noSideScroll(page)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: 'test-results/terrain-phone.png' })
})
