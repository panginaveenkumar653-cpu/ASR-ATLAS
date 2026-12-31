// Runs the built website in Microsoft Edge. The replies are invented and used only by these tests.
import { expect, test, type Page } from '@playwright/test'

async function serve(page: Page, { signedIn }: { signedIn: boolean }) {
  let hasSession = signedIn
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    if (path === '/auth/login') { hasSession = true; return route.fulfill({ status: 204 }) }
    if (path === '/auth/logout') { hasSession = false; return route.fulfill({ status: 204 }) }
    if (!hasSession) return route.fulfill({ status: 401, json: { code: 'SAMPLE', message: 'Sample', requestId: 'r' } })
    if (path === '/me') return route.fulfill({ json: { id: 'u1', name: 'Sample officer', role: 'DISTRICT_OFFICER', jurisdiction: { name: 'Sample district' } } })
    if (path === '/config') return route.fulfill({ json: { releaseVersion: 'sample-1', cutOffDate: '2026-12-31' } })
    return route.fulfill({ status: 404, json: {} })
  })
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('sign in with the keyboard only, return to the asked page, sign out, and Back shows nothing', async ({ page }) => {
  await serve(page, { signedIn: false })
  await page.goto('/works/w1?tab=money')
  await page.getByLabel('Username').focus()
  await page.keyboard.type('sample')
  await page.keyboard.press('Tab')
  await page.keyboard.type('sample-pass')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Work' })).toBeVisible()
  expect(page.url()).toContain('/works/w1?tab=money')
  await expect(page.getByText('Data cut-off: 31 Dec 2026')).toBeVisible()

  await page.getByRole('link', { name: 'Dashboard' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Username')).toBeVisible()
  await page.goBack()
  await expect(page.getByLabel('Username')).toBeVisible()
  await expect(page.getByText('Sample officer')).toHaveCount(0)
})

test('360 px wide: the menu opens, moves and closes, with no side scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await serve(page, { signedIn: true })
  await page.goto('/')
  const menu = page.getByRole('button', { name: 'Menu' })
  await expect(page.getByRole('link', { name: 'Damage' })).toBeHidden()
  await menu.click()
  expect(await noSideScroll(page)).toBe(true)
  await page.getByRole('link', { name: 'Damage' }).click()
  await expect(page.getByRole('heading', { name: 'Damage' })).toBeVisible()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('main')).toBeFocused()
  expect(await noSideScroll(page)).toBe(true)
})

test('API off: an error with Retry, not a blank page', async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.abort())
  await page.goto('/dashboard')
  await expect(page.getByRole('alert')).toContainText('Cannot reach the server')
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
})

test('connection lost while working: a notice appears, and goes when it returns', async ({ page, context }) => {
  await serve(page, { signedIn: true })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Atlas' })).toBeVisible()
  await context.setOffline(true)
  await expect(page.getByText(/No internet connection/)).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByText(/No internet connection/)).toHaveCount(0)
})
