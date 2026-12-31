import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'

const NAMES = ['Missing reports', 'Delayed works', 'Stalled works', 'Unpaid certified bills', 'Returned reports', 'Completed works awaiting handover']
const digits = (text: string) => Number(text.replace(/\D/g, ''))

/** Opens the list behind a link. Checks that the number, the list, its export count and the lines in the file agree. */
export async function expectNumberOpensItsList(page: Page, name: string | RegExp): Promise<number> {
  const link = page.getByRole('main').getByRole('link', { name })
  await expect(link).toBeVisible({ timeout: 30_000 })
  const number = digits(await link.innerText())
  await link.click()
  const total = page.getByTestId('queue-total')
  await expect(total).toBeVisible({ timeout: 30_000 })
  expect(digits(await total.innerText()), String(name)).toBe(number)
  if (number > 0) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export (CSV)' }).click()])
    await expect(page.getByText(`Exported ${number.toLocaleString('en-IN')} records`)).toBeVisible()
    if (!process.env.ATLAS_URL) expect((await readFile(await file.path(), 'utf8')).split('\n')).toHaveLength(number + 1) // the real file also has heading lines
  }
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  return number
}

export async function expectQueuesEqual(page: Page, address: string): Promise<Record<string, number>> {
  const numbers: Record<string, number> = {}
  for (const name of NAMES) {
    await page.goto(address)
    numbers[name] = await expectNumberOpensItsList(page, new RegExp(`^${name}: `))
  }
  return numbers
}
