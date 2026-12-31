// The replies below are made-up samples used only by tests. The app never loads them.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { isQueuePage } from '../api/checks.js'
import App from '../App.jsx'
import { QUEUES } from '../config/queues.js'

const asOf = '2027-01-04T06:00:00Z'
const row = {
  itemId: 'I1', work: { stableId: 'R1', recordKind: 'road', name: null, type: 'BT', villages: ['V'], mandal: 'Mandal one' },
  responsible: { name: 'Engineer two', phone: '9000000000' }, nextAction: 'Send the report', dueDate: '2027-01-02', isOverdue: true,
  latestEvidenceAt: '2026-12-30T06:00:00Z', billNumber: 'B7', pendingRupees: 1200.5,
}
let calls
let counts
let role
let exportTotal
beforeEach(() => {
  calls = []
  role = 'officer'
  exportTotal = null
  counts = Object.fromEntries(QUEUES.map(({ key }, index) => [key, index + 1]))
  HTMLAnchorElement.prototype.click = vi.fn()
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
})
function open(path, change = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    calls.push(url)
    const [address] = url.replace('/api/v1', '').split('?')
    const json = (body, status) => new Response(JSON.stringify(body), { status })
    if (change[address]) return change[address]()
    if (address === '/session') return json({ userId: 'U1', name: 'Sample', role, allAreas: true, areas: [] })
    if (address === '/atlas/filter-options') return json({ filters: { mandal: [{ value: 'M1', label: 'Mandal one' }] } })
    if (address === '/dashboard/queues') return json({ asOf, items: Object.entries(counts).map(([key, count]) => ({ key, count, rule: `Sample rule ${key}`, someNotChecked: key === 'delayed' })) })
    const [, key, kind] = /^\/dashboard\/queues\/([^/]+)\/(rows|export)$/.exec(address) ?? []
    if (kind === 'rows') return json({ asOf, total: counts[key], rows: counts[key] ? [row] : [] })
    if (kind === 'export') return new Response('x', { headers: { 'X-Total-Count': String(exportTotal ?? counts[key]) } })
    return json({}, 404)
  }))
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}
const queryOf = (part) => new URL(calls.filter((url) => url.includes(part)).at(-1), 'http://x').searchParams

test.each(QUEUES.map((queue, index) => [queue.key, queue.label, index + 1]))('%s: number, list and export use the same filter and agree', async (key, label, count) => {
  open('/dashboard?mandal=M1&status=_none')
  fireEvent.click(await screen.findByRole('link', { name: new RegExp(`^${label}`) }))
  expect(await screen.findByText(new RegExp(`^Rows .* of ${count}$`))).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Export this list/ }))
  expect(await screen.findByText(`✓ Exported ${count} records.`)).toBeTruthy()
  for (const part of ['/dashboard/queues?', `/${key}/rows`, `/${key}/export`]) {
    expect(queryOf(part).get('mandal'), part).toBe('M1')
    expect(queryOf(part).get('status'), part).toBe('_none')
  }
  expect(screen.getByText('Mandal: Mandal one; Work status: Not recorded')).toBeTruthy()
  expect(screen.queryByText(/Counts do not match/)).toBeNull()
})

test('a row shows who, what next, due date and age of the latest photo', async () => {
  open('/dashboard?queue=delayed')
  const table = await screen.findByRole('table')
  for (const text of ['Road name not recorded', 'Engineer two', 'Send the report', '2 Jan 2027', 'Overdue', /^5 days old/]) {
    expect(within(table).getByText(text), String(text)).toBeTruthy()
  }
  expect(within(table).getByRole('link', { name: /Call/ }).getAttribute('href')).toBe('tel:9000000000')
  expect(within(table).queryByText('B7')).toBeNull()
  expect(screen.getByText(/Sample rule delayed/)).toBeTruthy()
  expect(screen.getByText(/could not be checked/)).toBeTruthy()
})

test('the bill queue shows the bill and its pending amount', async () => {
  open('/dashboard?queue=unpaid-bills')
  expect(await screen.findByText('B7')).toBeTruthy()
  expect(screen.getByText('₹1,200.50')).toBeTruthy()
})

test('a queue the server has not counted says Not recorded and is not a link; zero is a real number', async () => {
  counts.stalled = null
  counts.delayed = 0
  open('/dashboard')
  expect((await screen.findByRole('link', { name: /^Delayed/ })).textContent).toContain('0')
  expect(screen.queryByRole('link', { name: /^Stalled/ })).toBeNull()
  expect(screen.getByText('Stalled').parentElement.textContent).toContain('Not recorded')
})

test('a different list total gives a warning, and a different export is not saved', async () => {
  exportTotal = 9
  open('/dashboard?queue=delayed', { '/dashboard/queues/delayed/rows': () => new Response(JSON.stringify({ asOf, total: 3, rows: [row] })) })
  expect(await screen.findByText(/Counts do not match: the summary says 2, but this list\s+has 3/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Export this list/ }))
  expect(await screen.findByText(/Not saved: the export has 9/)).toBeTruthy()
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled()
})

test('a live message refreshes the numbers and the list together, with no false warning', async () => {
  open('/dashboard?queue=delayed')
  await screen.findByText(/^Rows .* of 2$/)
  act(() => globalThis.liveSocket.receive('connect'))
  expect(globalThis.liveSocket.sent).toContainEqual(['watch', { kind: 'dashboard', id: 'all' }])
  counts.delayed = 8
  act(() => globalThis.liveSocket.receive('changed', { kind: 'dashboard', id: 'all' }))
  await waitFor(() => expect(screen.getByText(/^Rows .* of 8$/)).toBeTruthy())
  await waitFor(() => expect(screen.getByRole('link', { name: /^Delayed/ }).textContent).toContain('8'))
  expect(screen.queryByText(/Counts do not match/)).toBeNull()
})

test('the officer starts here; an engineer is refused before anything is asked', async () => {
  open('/')
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy()
})
test('an engineer is refused', async () => {
  role = 'engineer'
  open('/dashboard')
  expect(await screen.findByText('Access refused')).toBeTruthy()
  expect(calls.some((url) => url.includes('/dashboard'))).toBe(false)
})

test('no server: an error and no numbers; money sent as text is refused', async () => {
  open('/dashboard', { '/dashboard/queues': () => new Response('{}', { status: 503 }) })
  expect(await screen.findByText('Cannot reach the server')).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Queues' })).toBeNull()
  expect(isQueuePage({ asOf, total: 1, rows: [{ ...row, pendingRupees: '1200.00' }] })).toBe(false)
})
