// Opens random villages and works in every mandal, in a real browser.
// 2 villages and 2 works in each of 11 mandals = 22 of each.
import { randomInt } from 'node:crypto'
import { saveResults, signIn, waitUntilLoaded } from './session.mjs'

const MANDALS = 11
const EACH = 2
const PAGE_SIZE = 25
const { base, api, inTabs } = await signIn()

// All records of these kinds in one mandal have an equal chance.
async function pick(mandal, kinds) {
  const list = (kind, number) => api(`/atlas/records?mandal=${encodeURIComponent(mandal)}&kind=${kind}&page=${number}&pageSize=${PAGE_SIZE}`)
  const groups = []
  for (const kind of kinds) groups.push({ kind, total: (await list(kind, 1)).total })
  const total = groups.reduce((sum, group) => sum + group.total, 0)
  const positions = new Set()
  while (positions.size < Math.min(EACH, total)) positions.add(randomInt(total))
  const picked = []
  for (let position of positions) {
    const group = groups.find(({ total: size }) => position < size || ((position -= size), false))
    const { rows } = await list(group.kind, Math.floor(position / PAGE_SIZE) + 1)
    picked.push(rows[position % PAGE_SIZE])
  }
  return picked
}

async function openRecord(page, { address, record }) {
  const faults = []
  const onResponse = (response) => { if (response.url().includes('/api/') && response.status() >= 400) faults.push(`${response.status()} from ${new URL(response.url()).pathname}`) }
  const onError = (error) => faults.push(`Page error: ${error.message}`)
  page.on('response', onResponse).on('pageerror', onError)
  try {
    await page.goto(base + address)
    await waitUntilLoaded(page)
    const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
    const heading = (await page.locator('main h1').allInnerTexts()).join(' ').replace(/\s+/g, ' ')
    const name = record.name?.trim().replace(/\s+/g, ' ') || 'ot recorded' // "Not recorded" or "Road name not recorded"
    if (!heading.includes(name)) faults.push('The heading is not this record’s name')
    if (!text.includes(record.stableId)) faults.push('The record ID is not on the page')
    if (/undefined|\bNaN\b|\[object |Invalid Date/.test(text)) faults.push('A broken value is on the page')
    faults.push(...await page.locator('main .state-error h2, main .inline-error').allInnerTexts())
  } catch (error) {
    faults.push(error.message.split('\n')[0])
  }
  page.off('response', onResponse).off('pageerror', onError)
  return [...new Set(faults)]
}

// 1. Choose the records.
const { filters } = await api('/atlas/filter-options')
const mandals = filters.mandal.filter(({ value }) => value !== '_none')
const jobs = []
if (mandals.length !== MANDALS) jobs.push({ mandal: 'All', kind: 'mandals', problem: `Expected ${MANDALS} mandals, found ${mandals.length}` })
await Promise.all(mandals.flatMap(({ value, label }) =>
  [['village', ['habitation'], '/villages/'], ['work', ['road', 'structure'], '/works/']].map(async ([kind, kinds, path]) => {
    try {
      const records = await pick(value, kinds)
      if (records.length < EACH) jobs.push({ mandal: label, kind, problem: `Only ${records.length} found in this mandal` })
      for (const record of records) jobs.push({ mandal: label, kind, record, address: path + encodeURIComponent(record.stableId) })
    } catch (error) {
      jobs.push({ mandal: label, kind, problem: error.message })
    }
  })))

// 2. Open each one.
const results = await inTabs(jobs, async (page, job) => {
  const problems = job.problem ? [job.problem] : await openRecord(page, job)
  const result = problems.length ? 'PROBLEM' : 'OK'
  console.log(result.padEnd(7), job.mandal, job.address ?? '', problems.join('; '))
  return [job.mandal, job.kind, job.record?.stableId, job.address, result, problems.join('; ')]
})

const opened = (kind) => results.filter((row) => row[1] === kind && row[3]).length
const problems = results.filter((row) => row[4] === 'PROBLEM').length
console.log(`\nOpened ${opened('village')} villages and ${opened('work')} works in ${mandals.length} mandals. Problems: ${problems}`)
saveResults('random-pages', ['Mandal', 'Kind', 'ID', 'Page', 'Result', 'Problem'], results)
process.exitCode = problems || opened('village') < 20 || opened('work') < 20 ? 1 : 0
