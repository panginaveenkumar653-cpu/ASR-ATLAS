import { expect, type Page } from '@playwright/test'

const digits = (text: string | null | undefined) => Number((text ?? '').replace(/\D/g, ''))

/** Reads the four totals that must agree: count, map summary (on map + unmapped), list and export. */
export async function readTotals(page: Page) {
  const line = page.locator('[data-testid=count]:visible')
  await expect(line).toBeVisible({ timeout: 30_000 })
  const [, count, onMap, unmapped] = /^([\d,]+) records: ([\d,]+) on map, ([\d,]+) unmapped$/.exec(await line.innerText()) ?? []
  const total = digits(count)
  if (total === 0) {
    await expect(page.getByRole('heading', { name: 'No records' })).toBeVisible({ timeout: 30_000 })
    return { count: 0, map: digits(onMap) + digits(unmapped), list: 0, exported: 0 }
  }
  const list = page.getByTestId('list-total')
  await expect(list).toBeVisible({ timeout: 30_000 })
  const reply = page.waitForResponse((response) => response.url().includes('/exports/records'), { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export (CSV)' }).click()
  return { count: total, map: digits(onMap) + digits(unmapped), list: digits(await list.innerText()), exported: digits((await reply).headers()['x-total-count']) }
}

export async function expectSameTotals(page: Page): Promise<number> {
  const { count, ...others } = await readTotals(page)
  expect(others).toEqual({ map: count, list: count, exported: count })
  return count
}
