// Acceptance check: dashboard number = list total = rows inside the exported file.
// Runs for the whole district and then for each mandal.
import { readFileSync } from 'node:fs'
import { QUEUES } from '../src/config/queues.js'
import { saveResults, signIn, waitUntilLoaded } from './session.mjs'

const { base, api, inTabs } = await signIn()

// Counts records, not lines: a note inside quotes may hold a line break.
function countRecords(csv) {
  let quoted = false
  let records = 0
  let hasText = false
  for (const letter of csv) {
    if (letter === '"') quoted = !quoted
    if (letter === '\n' && !quoted) { records += hasText ? 1 : 0; hasText = false } else if (letter !== '\r') hasText = true
  }
  return records + (hasText ? 1 : 0) - 1 // minus the heading row
}
const toNumber = (text) => Number(text.replace(/\D/g, ''))

async function readList(page) {
  if (await page.getByRole('heading', { name: 'No records' }).count()) return 0
  return toNumber((await page.locator('.pager > span').first().innerText()).split(' of ').at(-1))
}

async function readExport(page) {
  const download = page.waitForEvent('download', { timeout: 60000 }).catch(() => null)
  await page.getByRole('button', { name: 'Export this list' }).click()
  const refused = page.locator('.export .inline-error').waitFor({ timeout: 60000 }).then(() => null, () => null)
  const file = await Promise.race([download, refused])
  return file ? countRecords(readFileSync(await file.path(), 'utf8')) : 'not saved'
}

const { filters } = await api('/atlas/filter-options')
const areas = [{ label: 'Whole district' }, ...filters.mandal]
const jobs = areas.flatMap(({ value, label }) => QUEUES.map((queue) => ({ value, area: label ?? 'Not recorded', queue })))

const results = await inTabs(jobs, async (page, { value, area, queue }) => {
  let number = ''
  let list = ''
  let exported = ''
  let result
  try {
    await page.goto(`${base}/dashboard${value ? `?mandal=${encodeURIComponent(value)}` : ''}`)
    await waitUntilLoaded(page)
    const link = page.locator('a.queue').filter({ hasText: queue.label })
    if (await link.count() === 0) {
      result = 'NOT COUNTED'
    } else {
      number = toNumber(await link.locator('strong').innerText())
      await link.click()
      await page.getByRole('heading', { name: queue.label }).waitFor()
      await waitUntilLoaded(page)
      list = await readList(page)
      exported = number === 0 && list === 0 ? 0 : await readExport(page) // the button is off for an empty list
      result = number === list && list === exported ? 'OK' : 'PROBLEM'
    }
  } catch (error) {
    result = `PROBLEM: ${error.message.split('\n')[0]}`
  }
  console.log(result.padEnd(12), area, '|', queue.label, '|', number, list, exported)
  return [area, queue.label, number, list, exported, result]
})

const bad = results.filter((row) => row.at(-1) !== 'OK').length
console.log(`\nCompared ${results.length} numbers. Not OK: ${bad}`)
saveResults('dashboard-counts', ['Area', 'Queue', 'Number', 'List', 'Export', 'Result'], results)
process.exitCode = bad ? 1 : 0
