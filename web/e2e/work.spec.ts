// The built website in Microsoft Edge, with one invented work.
import { expect, test } from '@playwright/test'
import { serveAtlas } from './fakeAtlas'
import { makeWork, serveWork } from './fakeWork'

for (const [name, width, height] of [['laptop', 1280, 720], ['phone', 360, 800]] as const) {
  test(`the four answers are visible without scrolling on a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await serveAtlas(page, { size: 1 })
    await serveWork(page)
    await page.goto('/works/W1')
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
    await page.waitForTimeout(900)
    await page.screenshot({ path: `test-results/work-${name}-top.png` })
    await page.screenshot({ path: `test-results/work-${name}.png`, fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    for (const question of ['What was promised?', 'What is delivered?', 'What is holding it up?', 'Who is responsible?']) {
      const box = await page.getByRole('region', { name: question }).boundingBox()
      expect((box?.y ?? 0) + (box?.height ?? Infinity), question).toBeLessThanOrEqual(height)
    }
  })
}

test('bottleneck added and closed, then handover: each save shows what the server stored', async ({ page }) => {
  const work = makeWork()
  work.accepted = { stage: 'Finished', progressPercent: 100, updatedAt: '2026-12-18T06:00:00Z', quantities: [] }
  await serveAtlas(page, { size: 1 })
  await serveWork(page, work)
  await page.goto('/works/W1')
  const top = page.getByRole('main')
  await expect(top.getByText('Completed, handover pending', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Add a bottleneck' }).click()
  await page.getByLabel('What is holding the work up?').fill('SAMPLE new reason')
  await page.getByLabel('Who must act?').selectOption('o1')
  await page.getByLabel('Due date').fill('2099-01-10')
  await page.getByRole('button', { name: 'Save bottleneck' }).click()
  const open = page.getByRole('list', { name: 'Open bottlenecks' })
  await expect(open).toContainText('SAMPLE new reason')

  await open.getByRole('button', { name: 'Close this bottleneck' }).first().click()
  await page.getByLabel(/^Closure proof/).fill('SAMPLE order 4')
  await page.getByRole('button', { name: 'Close bottleneck' }).click()
  await expect(page.getByRole('list', { name: 'Closed bottlenecks' })).toContainText('SAMPLE order 4')
  await expect(page.getByRole('list', { name: 'Closed bottlenecks' })).toContainText('SAMPLE letter 12')

  await page.getByRole('button', { name: 'Record handover' }).click()
  await page.getByLabel('Transfer document reference').fill('SAMPLE T-1')
  await page.getByLabel('Handover date').fill('2026-12-30')
  await page.getByRole('button', { name: 'Record handover' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Record handover' }).click()
  await expect(top.getByText('Handed over', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Handover' })).toContainText('Still to be paid on certified bills: ₹1,99,999.75')
  await expect(page.getByTestId('total-pending')).toHaveText('₹1,99,999.75')
})
