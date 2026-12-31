// The replies below are made-up samples used only by tests. The app never loads them.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App.jsx'
import { mapMismatch } from '../components/AtlasMap.jsx'
import { filterQuery, readFilters } from '../config/filters.js'
import { findMistakes } from '../pages/ProposePage.jsx'

// jsdom cannot draw maps, so a small stand-in reports one view. The real map is checked in a browser.
vi.mock('../components/MapView.jsx', async () => {
  const { useEffect } = await import('react')
  return {
    default: function FakeMap({ features, onViewChange, onSelect }) {
      useEffect(() => onViewChange({ bbox: [0, 0, 10, 10], zoom: 5 }), [onViewChange])
      return <button type="button" onClick={() => onSelect(features.map((f) => f.properties.stableId))}>fake map {features.length}</button>
    },
  }
})

const reply = (body, status = 200, headers) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
const summary = {
  counts: { habitation: { total: 1, mapped: 1 }, road: { total: 2, mapped: 1 }, structure: { total: 0, mapped: 0 } },
  bounds: [1, 1, 2, 2], costRupees: 500, costMissing: 1,
}
const point = (stableId, recordKind) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 1] }, properties: { stableId, recordKind, name: null } })
const options = {
  filters: {
    mandal: [{ value: 'M1', label: 'Mandal one' }, { value: 'M2', label: 'Mandal two' }],
    gp: [{ value: 'G1', label: 'GP one', mandal: 'M1' }, { value: 'G2', label: 'GP two', mandal: 'M2' }],
    contractor: [], status: [{ value: '_none', label: null }],
  },
}
const base = {
  'GET /session': { userId: 'U1', name: 'Sample officer', role: 'officer', allAreas: true, areas: [] },
  'GET /atlas/filter-options': options,
  'GET /atlas/summary': summary,
  'GET /atlas/features': { type: 'FeatureCollection', features: [point('H1', 'habitation'), point('R1', 'road')] },
  'GET /atlas/records': { total: 1, rows: [{ stableId: 'H1', recordKind: 'habitation', name: 'Sample', accessStatus: 'suspected_unconnected', doliStatus: null, noLinkedWork: true, noRoadWork: false }] },
}
let calls
function open(path, routes = {}) {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, request) => {
    calls.push({ url, ...request })
    const route = { ...base, ...routes }[`${request.method} ${url.replace('/api/v1', '').split('?')[0]}`]
    if (!route) return reply({}, 404)
    return typeof route === 'function' ? route(url) : reply(route)
  }))
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}
const lastCall = (part) => calls.filter(({ url }) => url.includes(part)).at(-1)
beforeEach(() => { HTMLAnchorElement.prototype.click = vi.fn(); URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn() })

test.each([
  'mandal=M1',
  'mandal=M1&gp=G1&status=_none',
  'department=D1&workType=T1&year=2025',
  'access=suspected_unconnected&noRoadWork=true',
  'grant=X1&contractor=C1&officer=O1&doli=yes&noLinkedWork=true',
])('summary, map, list and export are asked the same question: %s', async (query) => {
  open(`/atlas?${query}`, { 'GET /atlas/export': () => reply('x', 200, { 'X-Total-Count': '1' }) })
  fireEvent.click(await screen.findByRole('button', { name: /Export this list/ }))
  await screen.findByText(/Exported 1 records/)
  await waitFor(() => expect(lastCall('/atlas/features')).toBeTruthy())
  for (const part of ['/atlas/summary', '/atlas/features', '/atlas/records', '/atlas/export']) {
    const sent = new URL(lastCall(part).url, 'http://x').searchParams
    expect(filterQuery(readFilters(sent)), part).toBe(filterQuery(readFilters(new URLSearchParams(query))))
  }
})

test('an export with a different count is not saved', async () => {
  open('/atlas', { 'GET /atlas/export': () => reply('x', 200, { 'X-Total-Count': '9' }) })
  fireEvent.click(await screen.findByRole('button', { name: /Export this list/ }))
  expect(await screen.findByText(/Not saved: the export has 9 records but the list has 1/)).toBeTruthy()
  expect(URL.createObjectURL).not.toHaveBeenCalled()
})

test('a filter with no data says Not recorded; changing mandal clears the GP', async () => {
  open('/atlas?mandal=M1&gp=G1')
  await screen.findByRole('option', { name: 'GP one' })
  expect(within(screen.getByLabelText('Contractor')).getByText('Not recorded')).toBeTruthy()
  expect(screen.getByLabelText('Contractor').disabled).toBe(true)
  expect(screen.queryByRole('option', { name: 'GP two' })).toBeNull()
  fireEvent.change(screen.getByLabelText('Mandal'), { target: { value: 'M2' } })
  await waitFor(() => expect(lastCall('/atlas/summary').url).toMatch(/summary\?mandal=M2$/))
})

test('records without a location are explained and selected roads show their identity', async () => {
  open('/atlas')
  expect(await screen.findByText(/not on the map: Roads 1/)).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: 'fake map 2' }))
  expect(screen.getByText('Selected on the map (2)')).toBeTruthy()
  expect(screen.getByText('Road name not recorded')).toBeTruthy()
})

test('the map check only compares when everything is in view', () => {
  const features = [point('H1', 'habitation')]
  expect(mapMismatch(summary.counts, summary.bounds, [0, 0, 10, 10], features)).toBe(true)
  expect(mapMismatch(summary.counts, summary.bounds, [0, 0, 1.5, 10], features)).toBe(false)
  expect(mapMismatch(summary.counts, summary.bounds, [0, 0, 10, 10], [...features, point('R1', 'road')])).toBe(false)
})

const village = {
  stableId: 'H1', recordKind: 'habitation', name: 'Sample', gp: null, mandal: 'M', location: null, accessStatus: 'unknown', doliStatus: null,
  households: null, noLinkedWork: false, noRoadWork: false, costRupees: 500, costMissing: 0, structures: [], works: [],
  roads: [{ stableId: 'R1', recordKind: 'road', name: 'Shared road', costRupees: 500, servedVillages: [{ stableId: 'H1', name: 'Sample' }, { stableId: 'H2', name: 'Other' }] }],
}

test('search shows village, GP and mandal and opens the village by keyboard', async () => {
  open('/atlas', { 'GET /villages/search': { items: [{ stableId: 'H1', name: 'Sample', gp: 'GP one', mandal: null }] }, 'GET /villages/H1': village })
  const box = await screen.findByRole('combobox', { name: 'Find a village' })
  fireEvent.change(box, { target: { value: 'sam' } })
  expect((await screen.findByRole('option', { name: /GP: GP one · Mandal: Not recorded/ }))).toBeTruthy()
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(await screen.findByRole('heading', { level: 1, name: 'Sample' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Other' }).getAttribute('href')).toBe('/villages/H2')
  expect(screen.getByText(/counted once in totals/)).toBeTruthy()
})

test('the form finds empty and wrong values', () => {
  const blank = { name: '', mandal: '', gp: '', latitude: '', longitude: '', households: '' }
  expect(Object.keys(findMistakes(blank))).toEqual(['name', 'mandal', 'gp', 'latitude', 'longitude'])
  expect(findMistakes({ name: 'a', mandal: 'b', gp: 'c', latitude: '95', longitude: '1', households: '-2' })).toMatchObject({ latitude: expect.any(String), households: expect.any(String) })
})

test('duplicates must be checked before sending, then the proposal is pending', async () => {
  open('/proposals/new', {
    'GET /habitation-proposals/duplicates': { items: [{ stableId: 'H9', name: 'Similar', distanceMetres: 50 }] },
    'POST /habitation-proposals': { proposalId: 'P1', status: 'pending' },
    'GET /habitation-proposals/P1': { proposalId: 'P1', status: 'pending', name: 'New place', canDecide: false },
  })
  const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await screen.findByLabelText('Habitation name')
  fill('Habitation name', 'New place'); fill('Mandal', 'M1'); fill('Gram panchayat', 'G1'); fill('Latitude', '1'); fill('Longitude', '2')
  fireEvent.click(screen.getByRole('button', { name: 'Check for duplicates' }))
  const send = await screen.findByRole('button', { name: 'Send for approval' })
  expect(send.disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(send)
  expect(await screen.findByText('Pending officer decision')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  expect(JSON.parse(calls.find(({ method }) => method === 'POST').body)).toMatchObject({ latitude: 1, accuracyMetres: null, households: null, duplicatesSeen: ['H9'], requestId: expect.stringMatching(/^[0-9a-f]{32}$/) })
})
