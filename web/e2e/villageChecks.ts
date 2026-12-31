import { expect, type Page } from '@playwright/test'

/** At 1, 3, 5 and 10 km: the graph's parts add up to the list, and each part equals the filtered list. */
export async function expectGraphEqualsList(page: Page): Promise<number[]> {
  const totals: number[] = []
  for (const km of [1, 3, 5, 10]) {
    await page.getByRole('radio', { name: `${km} km`, exact: true }).check()
    await expect(page).toHaveURL(new RegExp(`km=${km}(&|$)`))
    // The graph's title has the distance. Its graph or its empty text appears together with the list.
    const graph = page.getByRole('region', { name: `Status of works within ${km} km` })
    await expect(graph.getByRole('button').or(graph.getByText('No works or buildings')).first()).toBeVisible({ timeout: 30_000 })
    const list = page.getByRole('region', { name: 'Works', exact: true })
    const count = list.getByTestId('works-total')
    await expect(count).toBeVisible({ timeout: 30_000 })
    const total = Number((await count.innerText()).replace(/^([\d,]+)[^]*$/, '$1').replaceAll(',', ''))
    await expect(graph.getByRole('alert')).toHaveCount(0)
    let sum = 0
    for (const part of await graph.getByRole('button').all()) {
      const value = Number((await part.locator('strong').innerText()).replaceAll(',', ''))
      sum += value
      if (value === 0) continue
      await part.click()
      await expect(count).toHaveText(new RegExp(`^${value.toLocaleString('en-IN')} of `))
      expect(await list.locator('ul[aria-label=Works] > li').count(), 'all rows, also those behind "Show all"').toBe(value)
      await part.click()
    }
    expect(sum, `${km} km`).toBe(total)
    totals.push(total)
  }
  return totals
}
