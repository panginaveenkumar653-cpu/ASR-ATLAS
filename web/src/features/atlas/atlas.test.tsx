// The replies below are invented and used only by these tests.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { routes } from '../../routes/routes'
import AuthProvider from '../auth/AuthProvider'
import { boundsOf, buildQuery, FILTERS, FLAGS, mapSchema, readView, titleText, type AtlasFeature } from './model'

const record = (id: string, extra: object = {}) => ({
  layer: 'roads', id, name: `Sample ${id}`, type: 'BT', villages: ['V1', 'V2'], gp: 'GP one', mandal: 'Mandal one', status: 'Halted', sourceStatus: 'Halted / stopped', access: null, workId: `w-${id}`, ...extra,
})
interface Call { path: string; params: URLSearchParams; signal: AbortSignal | null | undefined }
let calls: Call[]
let replies: Record<string, (call: Call) => unknown>
beforeEach(() => {
  calls = []
  replies = {
    '/me': () => ({ id: 'u1', name: 'Sample', role: 'DISTRICT_OFFICER', jurisdiction: null }),
    '/config': () => ({ releaseVersion: 'r1', cutOffDate: null }),
    '/filters': () => ({
      mandal: [{ value: 'm1', label: 'Mandal one' }, { value: 'm2', label: 'Mandal two' }],
      gp: [{ value: 'g1', label: 'Same name', mandal: 'm1' }, { value: 'g2', label: 'Same name', mandal: 'm2' }],
      status: [{ value: 'halted', label: 'Halted' }], contractor: [],
    }),
    '/damage-records': () => ({ items: [], total: 0, nextCursor: null }),
    '/atlas/summary': () => ({ total: 3, mapped: 2, unmapped: 1 }),
    '/atlas/records': ({ params }) => (params.get('mapped') === 'false'
      ? { items: [record('R9')], total: 1, nextCursor: null }
      : params.get('cursor') ? { items: [record('R3')], total: 3, nextCursor: null } : { items: [record('R1'), record('R2', { name: null })], total: 3, nextCursor: 'next' }),
    '/atlas/map': () => ({ type: 'FeatureCollection', features: [] }),
    '/search': () => ({ items: [] }),
  }
  vi.stubGlobal('fetch', vi.fn(async (address: string, init: RequestInit) => {
    const url = new URL(address, 'http://x')
    const call = { path: url.pathname.replace('/api/v1', ''), params: url.searchParams, signal: init.signal }
    calls.push(call)
    const reply = replies[call.path]
    const body = reply ? await reply(call) : null
    return body instanceof Response ? body : new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 })
  }))
  HTMLAnchorElement.prototype.click = vi.fn()
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
})
function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>)
  return { router, params: () => new URLSearchParams(router.state.location.search), path: () => router.state.location.pathname }
}
const last = (path: string) => calls.filter((call) => call.path === path).at(-1)

test('every filter and flag goes into the one query; unknown ones do not', () => {
  const all = Object.fromEntries([...FILTERS.map(({ name }) => [name, 'x']), ...FLAGS.map(({ name }) => [name, 'true'])])
  const query = new URLSearchParams(buildQuery(readView(new URLSearchParams({ ...all, selected: 'roads:1', junk: '1' }))))
  expect(Object.fromEntries(query)).toEqual({ ...all, layers: 'habitations,roads,structures' })
  expect(buildQuery(readView(new URLSearchParams('status=a&mandal=b')))).toBe(buildQuery(readView(new URLSearchParams('mandal=b&status=a'))))
  expect(readView(new URLSearchParams('layers=roads,nonsense')).layers).toEqual(['roads'])
})

test('summary, map, list and export send the same filters', async () => {
  replies['/exports/records'] = () => new Response('x', { headers: { 'X-Total-Count': '3' } })
  open('/?mandal=m1&status=halted&noRoadWork=true&layers=roads')
  await userEvent.click(await screen.findByRole('button', { name: 'Export (CSV)' }))
  await screen.findByText('Exported 3 records')
  const sent = ['/atlas/summary', '/atlas/map', '/atlas/records', '/exports/records'].map((path) => last(path)?.params.toString())
  expect(new Set(sent)).toEqual(new Set(['mandal=m1&status=halted&noRoadWork=true&layers=roads']))
})

test('an export with another total is not saved', async () => {
  replies['/exports/records'] = () => new Response('x', { headers: { 'X-Total-Count': '2' } })
  open('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Export (CSV)' }))
  expect(await screen.findByText(/Not saved. The file has 2 records, but the count is 3/)).toBeTruthy()
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled()
})

test('a new mandal clears a GP outside it, keeps one inside it, and GPs of the same name are told apart', async () => {
  const { params, router } = open('/?gp=g1')
  const mandal = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Mandal' })
  await screen.findByRole('option', { name: 'Same name (Mandal two)' })
  fireEvent.change(mandal, { target: { value: 'm1' } })
  await waitFor(() => expect(params().toString()).toBe('gp=g1&mandal=m1'))
  fireEvent.change(mandal, { target: { value: 'm2' } })
  await waitFor(() => expect(params().toString()).toBe('mandal=m2'))
  await router.navigate(-1)
  await waitFor(() => expect(params().toString()).toBe('gp=g1&mandal=m1'))
  await waitFor(() => expect(mandal.value).toBe('m1'))
})

test('counts come from the summary, Unmapped opens its list, and the next page is added', async () => {
  const { params } = open('/')
  expect((await screen.findAllByText('3 records: 2 on map, 1 unmapped')).length).toBeGreaterThan(0)
  await userEvent.click(await screen.findByRole('button', { name: 'Show more' }))
  expect(await screen.findByText('Showing 3 of 3')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Unmapped (1)' }))
  expect(await screen.findByText('Unmapped records: 1')).toBeTruthy()
  expect(params().get('unmapped')).toBe('true')
  expect(screen.queryByText(/do not agree/)).toBeNull()
})

test('totals that disagree are pointed out', async () => {
  replies['/atlas/summary'] = () => ({ total: 4, mapped: 3, unmapped: 1 })
  open('/')
  expect(await screen.findByText(/totals from the server do not agree/)).toBeTruthy()
})

test('selecting shows the record; an unnamed road shows type, village and ID; a building without work has no work link', async () => {
  replies['/atlas/records'] = () => ({ items: [record('R2', { name: null }), record('S1', { layer: 'structures', status: 'Existing, no active work', sourceStatus: null, workId: null })], total: 3, nextCursor: null })
  open('/')
  await userEvent.click(await screen.findByRole('button', { name: /Road name not recorded · BT · V1, V2 · ID: R2/ }))
  const detail = await screen.findByRole('region', { name: 'Selected record' })
  expect(within(detail).getByText('Source: Halted / stopped')).toBeTruthy()
  expect(within(detail).getByRole('link', { name: 'Open work' }).getAttribute('href')).toBe('/works/w-R2')
  await userEvent.click(screen.getByRole('button', { name: /Sample S1/ }))
  const second = await screen.findByRole('region', { name: 'Selected record' })
  expect(await within(second).findByText('Existing, no active work')).toBeTruthy()
  expect(within(second).queryByRole('link')).toBeNull()
})

const villages = [{ kind: 'village', ...record('H1', { name: 'Kotha' }) }, { kind: 'village', ...record('H2', { name: 'Kotha', gp: 'GP two', mandal: 'Mandal two' }) }]
test('search waits, sends one request, shows GP and mandal, and works by keyboard', async () => {
  replies['/search'] = () => ({ items: villages.map(({ layer: _, ...item }) => item) })
  const { path } = open('/')
  const box = await screen.findByRole('combobox', { name: /Search villages/ })
  await userEvent.type(box, 'kotha')
  await screen.findAllByRole('option', { name: /Kotha/ })
  expect(calls.filter((call) => call.path === '/search').map(({ params }) => params.get('q'))).toEqual(['kotha'])
  expect(screen.getByRole('option', { name: /GP two GP, Mandal two mandal/ })).toBeTruthy()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  await userEvent.type(box, ' ')
  await screen.findByRole('listbox')
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
  await waitFor(() => expect(path()).toBe('/habitations/H2'))
})

test('a newer search cancels the older request, and a late answer is not shown', async () => {
  let answerFirst: (value: unknown) => void = () => {}
  replies['/search'] = ({ params }) => (params.get('q') === 'ko' ? new Promise((done) => { answerFirst = done }) : { items: [] })
  open('/')
  const box = await screen.findByRole('combobox', { name: /Search villages/ })
  await userEvent.type(box, 'ko')
  await waitFor(() => expect(last('/search')?.params.get('q')).toBe('ko'))
  const first = last('/search')
  await userEvent.type(box, 'x')
  await waitFor(() => expect(first?.signal?.aborted).toBe(true))
  answerFirst({ items: villages })
  expect(await screen.findByText(/Nothing found/)).toBeTruthy()
  expect(screen.queryByRole('option', { name: /Kotha/ })).toBeNull()
})

test('one failed part does not hide the others', async () => {
  replies['/atlas/summary'] = () => new Response('{}', { status: 500 })
  replies['/atlas/map'] = () => new Response('{}', { status: 404 })
  open('/')
  expect(await screen.findByRole('button', { name: /Sample R1/ })).toBeTruthy()
  expect(await screen.findByText(/Some records are not on the map/)).toBeTruthy()
  expect((await screen.findAllByText('Count not available', undefined, { timeout: 3000 })).length).toBeGreaterThan(0)
  expect(screen.queryByText(/0 records/)).toBeNull()
})

test('map shapes are checked, and bounds hold every point', () => {
  const feature = (geometry: object) => ({ type: 'Feature', geometry, properties: record('R1') })
  const parse = (geometry: object) => mapSchema.safeParse({ type: 'FeatureCollection', features: [feature(geometry)] })
  expect(parse({ type: 'Point', coordinates: [null, 1] }).success).toBe(false)
  expect(parse({ type: 'Point', coordinates: [1, 182] }).success).toBe(false)
  expect(parse({ type: 'LineString', coordinates: [[1, 1]] }).success).toBe(false)
  const good = parse({ type: 'MultiLineString', coordinates: [[[1, 2], [3, 4]], [[-1, 9], [0, 0]]] })
  expect(good.success && boundsOf(good.data.features as AtlasFeature[])).toEqual([-1, 0, 3, 9])
  expect(boundsOf([])).toBeNull()
  expect(titleText({ layer: 'roads', name: ' ', type: null, villages: null, id: 'R7' })).toBe('Road name not recorded · Type not recorded · Village not recorded · ID: R7')
})
