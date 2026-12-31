import { expect, test } from '@playwright/test'

const GALLERY = 'http://localhost:5198/e2e/gallery/'

test('components fit 360 px, and a wide table scrolls inside its own box', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 1000 })
  await page.goto(GALLERY)
  const table = page.getByRole('region', { name: 'Sample' })
  await expect(table).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  expect(await table.evaluate((box) => box.scrollWidth > box.clientWidth)).toBe(true)
})

test('the dialog holds the keyboard, closes on Escape and gives focus back', async ({ page }) => {
  await page.goto(GALLERY)
  const open = page.getByRole('button', { name: 'Open dialog' })
  await open.click()
  await expect(page.getByRole('dialog', { name: 'Return this report?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(open).toBeFocused()
})
