// Shared by the two checks: opens Microsoft Edge, signs in, and saves the results.
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const { ATLAS_URL, ATLAS_USER, ATLAS_PASSWORD } = process.env
if (!ATLAS_URL || !ATLAS_USER || !ATLAS_PASSWORD) {
  console.error('Set ATLAS_URL, ATLAS_USER and ATLAS_PASSWORD first. See docs/FIELD_TEST.md.')
  process.exit(2)
}
const TABS = 4
const base = ATLAS_URL.replace(/\/$/, '')

export async function signIn() {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ acceptDownloads: true }) // tabs share one sign-in
  const page = await context.newPage()
  await page.goto(base)
  await page.getByLabel('Username').fill(ATLAS_USER)
  await page.getByLabel('Password').fill(ATLAS_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Sign out' }).waitFor()

  // Uses the same session cookie as the page.
  async function api(path) {
    const response = await page.request.get(`${base}/api/v1${path}`)
    if (!response.ok()) throw new Error(`${path} answered ${response.status()}`)
    return response.json()
  }
  // Four tabs share the work, so a check takes about a minute. Results keep the order of the list.
  async function inTabs(items, task) {
    const waiting = [...items.entries()]
    const results = []
    await Promise.all(Array.from({ length: TABS }, async () => {
      const tab = await context.newPage()
      tab.setDefaultTimeout(20000)
      for (let next = waiting.shift(); next; next = waiting.shift()) results[next[0]] = await task(tab, next[1])
    }))
    await browser.close()
    return results
  }
  return { base, api, inTabs }
}

// Waits until the page shows its content or an error, and no part says "Loading".
export const waitUntilLoaded = (page) => page.waitForFunction(() =>
  document.querySelector('main h1, main .state-error') &&
  ![...document.querySelectorAll('main [role=status]')].some((item) => item.textContent.startsWith('Loading')) &&
  ![...document.querySelectorAll('.queue, .tab-count')].some((item) => item.textContent.includes('Loading')))

export function saveResults(name, header, rows) {
  const cell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`
  const folder = new URL('results/', import.meta.url)
  mkdirSync(folder, { recursive: true })
  const file = `${name}-${new Date().toISOString().slice(0, 16).replace(':', '')}.csv`
  writeFileSync(new URL(file, folder), `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}`)
  console.log(`Saved: checks/results/${file}`)
}
