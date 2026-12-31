// The replies below are made-up samples used only by tests. The app never loads them.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import App from '../App.jsx'

const officer = { userId: 'U1', name: 'Sample officer', role: 'officer', allAreas: true, areas: [] }
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })

function open(path, routes) {
  const fetchMock = vi.fn(async (url, options) => {
    const route = { 'GET /session': officer, ...routes }[`${options.method} ${url.replace('/api/v1', '').split('?')[0]}`]
    if (!route) return reply({}, 404)
    return typeof route === 'function' ? route(url, options) : reply(route)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
  return fetchMock
}

test('shows a difference with its explanation and links the imported count', async () => {
  open('/reconciliation', {
    'GET /reconciliation': { items: [{ key: 'roads', count: 2430, explanation: 'Sample reason' }] },
  })
  const row = (await screen.findByRole('rowheader', { name: 'Roads' })).closest('tr')
  expect(within(row).getByText('5 fewer than Excel')).toBeTruthy()
  expect(within(row).getByText('Sample reason')).toBeTruthy()
  expect(within(row).getByRole('link').getAttribute('href')).toBe('/reconciliation/roads')
})

test('a count the API leaves out is not recorded, never the expected figure or zero', async () => {
  open('/reconciliation', { 'GET /reconciliation': { items: [] } })
  const row = (await screen.findByRole('rowheader', { name: 'Habitations' })).closest('tr')
  expect(within(row).getAllByText('Not recorded')).toHaveLength(2)
  expect(within(row).getByText('Cannot compare')).toBeTruthy()
  expect(within(row).queryByRole('link')).toBeNull()
})

test.each([
  [401, 'Your session has ended. Sign in again.'],
  [403, 'Access refused'],
  [404, 'Data not available'],
  [500, 'The server had a problem'],
  [503, 'Cannot reach the server'],
])('HTTP %i shows "%s"', async (status, title) => {
  open('/reconciliation', { 'GET /reconciliation': () => reply({}, status) })
  expect(await screen.findByText(title)).toBeTruthy()
  expect(screen.queryByRole('table')).toBeNull()
})

test('a reply in the wrong format is refused', async () => {
  open('/reconciliation', { 'GET /reconciliation': { items: [{ key: 'roads', count: '2435' }] } })
  expect(await screen.findByText('Unexpected reply from the server')).toBeTruthy()
})

test('unnamed road shows type, village and ID; test rows are labelled', async () => {
  open('/data-quality/unnamed-roads', {
    'GET /data-quality': { items: [{ key: 'unnamed-roads', count: 1 }] },
    'GET /data-quality/unnamed-roads/rows': {
      total: 1,
      rows: [{ stableId: 'SAMPLE-1', recordKind: 'road', name: ' ', type: 'BT', villages: ['Sample'], mandal: null, isTest: true }],
    },
  })
  const text = (await screen.findByText('Road name not recorded')).closest('td').textContent
  expect(text).toContain('Type: BT · Village: Sample · ID: SAMPLE-1')
  expect(screen.getByText('TEST ENTRY')).toBeTruthy()
})

test('the next page is requested from the server', async () => {
  const fetchMock = open('/reconciliation/roads', {
    'GET /reconciliation': { items: [{ key: 'roads', count: 30 }] },
    'GET /reconciliation/roads/rows': { total: 30, rows: [{ stableId: 'SAMPLE-1', recordKind: 'road', name: 'Sample' }] },
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Next' }))
  await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes('page=2&pageSize=25'))).toBe(true))
})

test('warns when the summary count and list total disagree', async () => {
  open('/reconciliation/roads', {
    'GET /reconciliation': { items: [{ key: 'roads', count: 3 }] },
    'GET /reconciliation/roads/rows': { total: 0, rows: [] },
  })
  expect(await screen.findByText(/Counts do not match/)).toBeTruthy()
  expect(screen.getByText('No records')).toBeTruthy()
})

const unmatched = (canConfirm) => ({
  'GET /data-quality': { items: [{ key: 'unmatched-works', count: 1 }] },
  'GET /data-quality/unmatched-works/rows': {
    total: 1,
    rows: [{ stableId: 'SAMPLE-1', recordKind: 'structure', name: 'Sample work', canConfirm,
      suggestion: { habitationId: 'SAMPLE-H', name: 'Sample village', gp: null, mandal: null, distanceMetres: 120 } }],
  },
})

test('no confirm button unless the server allows it', async () => {
  open('/data-quality/unmatched-works', unmatched(false))
  expect(await screen.findByText('Suggested only. An officer must confirm.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm this village' })).toBeNull()
})

test('a village is saved only after the second click', async () => {
  const fetchMock = open('/data-quality/unmatched-works', {
    ...unmatched(true),
    'POST /works/SAMPLE-1/village-match': { stableId: 'SAMPLE-1' },
  })
  const posts = () => fetchMock.mock.calls.filter(([, options]) => options.method === 'POST')
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm this village' }))
  expect(posts()).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: 'Yes, link it' }))
  expect(await screen.findByText(/is now linked to Sample village/)).toBeTruthy()
  expect(posts()).toHaveLength(1)
  expect(JSON.parse(posts()[0][1].body)).toEqual({ habitationId: 'SAMPLE-H' })
})

test('a refused confirmation says it was not saved', async () => {
  open('/data-quality/unmatched-works', {
    ...unmatched(true),
    'POST /works/SAMPLE-1/village-match': () => reply({}, 403),
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm this village' }))
  fireEvent.click(screen.getByRole('button', { name: 'Yes, link it' }))
  expect(await screen.findByText(/Not saved. Access refused/)).toBeTruthy()
})
