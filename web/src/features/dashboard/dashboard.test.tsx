// The replies below are invented and used only by these tests.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { routes } from '../../routes/routes'
import { fakeSocket } from '../../test/fakeSocket'
import AuthProvider from '../auth/AuthProvider'
import { exportQuery, figuresSchema, filterQuery, listAddress, readList } from './model'

const NAMES = ['missing-reports', 'delayed-works', 'stalled-works', 'unpaid-bills', 'returned-reports', 'awaiting-handover']
const counts = Object.fromEntries(NAMES.map((name) => [name, 1]))
const makeFigures = () => ({
  queues: NAMES.map((name, index) => ({ name, count: index, oldestDays: index === 2 ? null : 9, oldestOwner: index === 3 ? null : 'Sample owner', rule: 'Sample rule' })),
  totalWorks: 10, statuses: ['Not started', 'In progress', 'Halted', 'Completed, handover pending', 'Handed over'].map((status) => ({ status: status as string | null, count: 2 })),
  mandals: [{ value: 'm1', label: 'Mandal one', works: 10, queues: counts }],
})
const row = {
  id: 'r1', workId: 'w1', layer: 'roads', name: null, type: 'BT', villages: ['V1'], mandal: 'Mandal one', status: 'Halted', sourceStatus: null, reason: 'No visit', daysOverdue: 14, nextAction: null,
  owner: { name: 'Person of that week', phone: null }, assignedNow: { name: 'Person of today', phone: null }, week: { from: '2026-12-10', to: '2026-12-16' },
}
let figures: ReturnType<typeof makeFigures>
let asked: string[]
let role: string
let reportingWeek: object
beforeEach(() => {
  figures = makeFigures(); asked = []; role = 'DEE'; reportingWeek = { from: '2026-12-24', to: '2026-12-30' }
  vi.stubGlobal('fetch', vi.fn(async (address: string) => {
    const path = address.replace(/^.*\/api\/v1/, '')
    asked.push(path)
    const reply = path === '/me' ? { id: 'u1', name: 'Sample', role, jurisdiction: { name: 'Sample area' } }
      : path === '/config' ? { releaseVersion: 'r1', cutOffDate: null, reportingWeek }
        : path === '/filters' ? { mandal: [{ value: 'm1', label: 'Mandal one' }] }
          : /^\/dashboard\/queues(\?|$)/.test(path) ? figures : path.startsWith('/dashboard/queues/') ? { items: [row], total: 1, nextCursor: null } : null
    return new Response(JSON.stringify(reply ?? {}), { status: reply ? 200 : 404 })
  }))
})
afterEach(() => { vi.useRealTimers() })
function open(path = '/dashboard') {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>)
  return router
}
const loads = () => asked.filter((path) => /^\/dashboard\/queues(\?|$)/.test(path)).length

test('the figures, the list and the export use the same filters', () => {
  const filters = { mandal: 'm1', grant: 'g 1' }
  expect(filterQuery(filters)).toBe('mandal=m1&grant=g+1')
  expect(exportQuery(filters, { name: 'works', workStatus: 'Halted' })).toBe('queue=works&mandal=m1&grant=g+1&workStatus=Halted')
  expect(listAddress(filters, 'delayed-works', { mandal: 'm2' })).toBe('/dashboard?mandal=m2&grant=g+1&list=delayed-works')
  expect(readList(new URLSearchParams('list=nonsense'))).toBeNull()
  expect(readList(new URLSearchParams('list=works&workStatus=nonsense'))).toEqual({ name: 'works', workStatus: null })
})

test('a queue or a status that is left out is refused, not shown as 0', () => {
  expect(figuresSchema.safeParse(figures).success).toBe(true)
  expect(figuresSchema.safeParse({ ...figures, queues: figures.queues.slice(1) }).success).toBe(false)
  expect(figuresSchema.safeParse({ ...figures, statuses: figures.statuses.slice(1) }).success).toBe(false)
})

test('each queue shows its count, the oldest age and its owner', async () => {
  open()
  const cards = within(within(await screen.findByRole('region', { name: 'Needs action' })).getByRole('list')).getAllByRole('listitem').map((card) => card.textContent)
  expect(cards).toHaveLength(6)
  expect(cards[0]).toBe('Missing reports0 missed visitsSample rule')
  expect(cards[1]).toContain('1 workOldest: 9 days, with Sample owner')
  expect(cards[2]).toContain('Oldest: Not recorded, with Sample owner')
  expect(cards[3]).toContain('3 billsOldest: 9 days, with Not recorded')
})

test('the reporting week comes from /config, whatever its first day', async () => {
  open()
  expect(await screen.findByText('Reporting week: Thu, 24 Dec 2026 to Wed, 30 Dec 2026')).toBeTruthy()
})

test('a reporting week without dates is not recorded, and the data release still shows', async () => {
  reportingWeek = {}
  open()
  expect(await screen.findByText('Data release: r1')).toBeTruthy()
  expect(screen.getByText(/^Reporting week:/).textContent).toBe('Reporting week: Not recorded')
})

test('the status bars are a table, and numbers that do not add up are reported', async () => {
  figures.totalWorks = 11
  open()
  const table = await screen.findByRole('table', { name: 'Number of works in each status' })
  expect(within(table).getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(figures.statuses.map(({ status }) => status))
  expect(within(table).getByRole('link', { name: 'Halted: 2' }).getAttribute('href')).toBe('/dashboard?list=works&workStatus=Halted')
  expect(screen.getByText(/do not add up/)).toBeTruthy()
})

test('a missed visit names the person of that week, and today’s person apart', async () => {
  open('/dashboard?list=missing-reports&mandal=m1')
  const table = await screen.findByRole('table')
  expect(within(table).getByRole('columnheader', { name: 'Responsible in that week' })).toBeTruthy()
  const cells = within(table).getAllByRole('cell').map((cell) => cell.textContent)
  expect(cells[3]).toBe('No visitWeek: 10 Dec 2026 to 16 Dec 2026')
  expect(cells[4]).toBe('Person of that weekAssigned now: Person of today')
  expect(cells[6]).toBe('Not recorded')
  expect(asked).toContain('/dashboard/queues/missing-reports?mandal=m1')
  // The figure says 0 and the list has 1.
  expect(await screen.findByText(/The dashboard number is 0, but this list has 1/)).toBeTruthy()
})

test('accepted reports cause one refetch, and its numbers come from the API', async () => {
  open()
  await screen.findByRole('link', { name: 'Delayed works: 1' })
  expect(screen.getByText(/^Reconnecting, last updated/)).toBeTruthy()
  act(() => fakeSocket.fire('connect'))
  expect(screen.getByText('Live')).toBeTruthy()
  const before = loads()
  figures.queues[1] = { ...figures.queues[1] as (typeof figures.queues)[number], count: 7 }
  act(() => { fakeSocket.fire('report:accepted'); fakeSocket.fire('report:accepted') })
  await screen.findByRole('link', { name: 'Delayed works: 7' }, { timeout: 3000 })
  expect(loads()).toBe(before + 1)
})

test('after a break it refetches on reconnecting', async () => {
  open()
  await screen.findByRole('link', { name: 'Delayed works: 1' })
  act(() => fakeSocket.fire('connect'))
  act(() => fakeSocket.fire('disconnect'))
  const before = loads()
  act(() => fakeSocket.fire('connect'))
  await waitFor(() => expect(loads()).toBe(before + 1), { timeout: 3000 })
})

test('without a connection it refetches every 60 seconds and on focus, and tries a refused connection again', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  open()
  await screen.findByRole('link', { name: 'Delayed works: 1' })
  const before = loads()
  fakeSocket.active = false
  await act(() => vi.advanceTimersByTimeAsync(61_000))
  await waitFor(() => expect(loads()).toBe(before + 1))
  await act(() => vi.advanceTimersByTimeAsync(2_500))
  expect(fakeSocket.connectCalls).toBe(1)
  act(() => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(loads()).toBe(before + 2))
  act(() => fakeSocket.fire('connect'))
  await act(() => vi.advanceTimersByTimeAsync(1_000))
  const live = loads()
  await act(() => vi.advanceTimersByTimeAsync(130_000))
  expect(loads()).toBe(live) // live: no polling
})

test('changing a filter asks for new figures', async () => {
  open()
  await screen.findByRole('option', { name: 'Mandal one' })
  await userEvent.selectOptions(screen.getByLabelText('Mandal'), 'm1')
  await waitFor(() => expect(asked).toContain('/dashboard/queues?mandal=m1'))
})

test('a field engineer cannot open the dashboard', async () => {
  role = 'EA'
  open()
  expect(await screen.findByText(/You do not have access/)).toBeTruthy()
  expect(loads()).toBe(0)
})
