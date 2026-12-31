// The replies below are invented and used only by these tests.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { routes } from '../../routes/routes'
import { circleOutline } from '../atlas/circle'
import AuthProvider from '../auth/AuthProvider'
import { countsAgree, urgentFirst, type NearbyItem } from './model'

const nobody = { contractor: null, ea: null, aeAee: null, dee: null, ee: null }
const item = (id: string, extra: Partial<NearbyItem> = {}): NearbyItem => ({
  layer: 'structures', id, name: `Sample ${id}`, type: 'School', villages: null, gp: null, mandal: null, status: 'In progress', sourceStatus: 'WIP', access: null, workId: `w-${id}`,
  relation: 'nearby', department: null, progressPercent: null, cost: null, isOverdue: false, lastUpdateAt: null, straightMetres: 500, people: nobody, geometry: null, ...extra,
})
const village = {
  id: 'H1', name: 'Sample village', gp: 'GP one', mandal: null, location: null, access: 'Suspected unconnected', doliStatus: null, canDecideAccess: true,
  mapCheck: { access: 'Suspected unconnected', checkedAt: '2026-12-01T06:30:00Z' }, accessDecisions: [] as object[],
  nearestRoad: { name: 'Sample road', surface: 'WBM', straightMetres: 52_000, isVeryFar: true },
  facilities: [{ type: 'phc', nearest: { id: 'f1', name: 'Sample PHC', village: 'V2', condition: null, straightMetres: 2000, roadMetres: 3500, isVeryFar: false, location: null } }, { type: 'school', nearest: null }] as unknown,
  nearestVillages: [{ id: 'H2', name: 'Next village', gp: null, mandal: null, access: null, location: null, straightMetres: 900 }],
}
const none = { completed: 0, inProgress: 0, halted: 0, notStarted: 0, existing: 0, notRecorded: 0 }
const way = { type: 'LineString', coordinates: [[0.1, 0.1], [0.12, 0.13]] }
const route = (value: object | null, facilityId = 'f1') => ({ type: 'phc', facilityId, route: value })
let replies: Record<string, () => unknown>
let sent: { path: string; body: unknown }[]
beforeEach(() => {
  sent = []
  replies = {
    '/me': () => ({ id: 'u1', name: 'Sample', role: 'AE_AEE', jurisdiction: null }),
    '/config': () => ({ releaseVersion: 'r1', cutOffDate: null }),
    '/habitations/H1': () => village,
    '/habitations/H1/nearby?km=5': () => ({ counts: { ...none, inProgress: 1, halted: 1, existing: 1 }, total: 3, nextCursor: 'b', items: [item('A'), item('B', { status: 'Halted', relation: 'linked', straightMetres: 4000 })] }),
    '/habitations/H1/nearby?km=5&cursor=b': () => ({ counts: none, total: 3, nextCursor: null, items: [item('C', { status: 'Existing, no active work', workId: null, straightMetres: 10 })] }),
    '/habitations/H1/nearby?km=10': () => ({ counts: { ...none, inProgress: 2 }, total: 1, nextCursor: null, items: [item('A')] }),
    '/habitations/H1/routes': () => ({ items: [route({ state: 'connected', roadMetres: 6300, startGapMetres: 1200, geometry: way })] }),
    '/habitations/H1/timeline': () => ({ items: [], total: 0, nextCursor: null }),
    'POST /habitations/H1/access-decision': () => ({}),
  }
  vi.stubGlobal('fetch', vi.fn(async (address: string, init: RequestInit = {}) => {
    const path = address.replace(/^.*\/api\/v1/, '')
    if (init.method === 'POST') sent.push({ path, body: JSON.parse(String(init.body)) })
    const reply = replies[(init.method === 'POST' ? 'POST ' : '') + path]?.()
    return reply instanceof Response ? reply : new Response(JSON.stringify(reply ?? {}), { status: reply ? 200 : 404 })
  }))
})
function open(path = '/habitations/H1') {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>)
  return router
}
const section = (name: string | RegExp) => screen.findByRole('region', { name })

test('access: needs a field check, Doli on its own line, and nothing guessed', async () => {
  open()
  const part = await section('Road access')
  expect(await within(part).findByText('Needs field check')).toBeTruthy()
  expect((within(part).getByText(/^Doli status:/))?.textContent).toContain('Doli status: Not recorded')
  expect((part)?.textContent).toContain('Sample road (WBM)')
  expect((part)?.textContent).toContain('Check data. A closer one may be missing from the records.')
  expect((part)?.textContent).toContain('Straight-line distance. The road journey can be longer.')
})

test('works: every page is loaded, halted first, and a graph part filters the list', async () => {
  open()
  const part = await section('Works')
  const list = await within(part).findByRole('list', { name: 'Works' })
  expect(within(list).getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Sample B', 'Sample C', 'Sample A'])
  expect((within(list).getAllByRole('listitem')[0])?.textContent).toContain('Linked to this village')
  expect((within(list).getByRole('link', { name: 'Sample A' })).getAttribute('href')).toBe('/works/w-A')
  expect(within(list).queryByRole('link', { name: 'Sample C' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /^Existing, no active work 1/ }))
  expect(within(part).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Sample C'])
  expect((await section('Who is in charge'))?.textContent).toContain('There is no work here to be in charge of.')
})

test('counts that do not match the list are reported, not hidden', async () => {
  open('/habitations/H1?km=10')
  expect(await screen.findByText(/counts from the server do not match/)).toBeTruthy()
  expect(countsAgree({ counts: { ...none, halted: 1 }, total: 1, items: [item('A', { status: 'Halted' })] })).toBe(true)
  expect(countsAgree({ counts: { ...none, halted: 1 }, total: 1, items: [item('A')] })).toBe(false)
})

test('facilities: none recorded is not 0 km, and the road distance shows only when sent', async () => {
  open()
  const part = await section('Nearest facilities')
  const rows = await within(part).findAllByRole('listitem')
  expect(rows).toHaveLength(8)
  expect((rows[0])?.textContent).toMatch(/^SchoolNone recorded$/)
  expect((rows[3])?.textContent).toContain('Condition: Not recorded')
  expect((rows[3])?.textContent).not.toContain('3.5 km') // not confirmed by the routes reply
  expect((part)?.textContent).not.toMatch(/\b0 k?m\b/)
})

test('road distance: only for a connected route to the same facility, beside the straight line', async () => {
  const phc = async () => (await within(await section('Nearest facilities')).findAllByRole('listitem'))[3]?.textContent
  const shows = async (reply: unknown, words: string) => {
    replies['/habitations/H1/routes'] = () => reply
    open()
    await waitFor(async () => expect(await phc()).toContain(words))
    const all = await phc()
    cleanup()
    return all
  }
  const connected = { state: 'connected', roadMetres: 6300, startGapMetres: 1200, geometry: way }
  const all = await shows({ items: [route(connected)] }, 'By road: 6.3 km. The road starts 1.2 km from the village, straight line.')
  expect(all).toContain('2 km')
  expect(await shows({ items: [route({ state: 'not_connected' })] }, 'Road lines do not connect in the data')).not.toMatch(/6\.3|3\.5/)
  await shows({ items: [route(null)] }, 'By road: Not recorded')
  await shows({ items: [route(connected, 'another PHC')] }, 'By road: Not recorded')
  await shows({ items: [route({ ...connected, startGapMetres: null })] }, 'From the village to the start of the road: Not recorded')
  // Connected without a line to draw, or without a distance, is not a confirmation.
  await shows({ items: [route({ ...connected, geometry: null })] }, 'By road: not loaded')
  await shows({ items: [route({ ...connected, roadMetres: null })] }, 'By road: not loaded')
  await shows(new Response('{}', { status: 404 }), 'By road: not loaded')
})

test('a broken part shows its own error only', async () => {
  village.facilities = 'nonsense'
  replies['/habitations/H1/timeline'] = () => new Response('{}', { status: 500 })
  open()
  expect(await within(await section('Nearest facilities')).findByRole('alert')).toBeTruthy()
  expect(await within(await section('Engineer visits and photos')).findByRole('alert', {}, { timeout: 5000 })).toBeTruthy()
  expect((await within(await section('Nearest villages')).findByRole('link', { name: 'Next village' })).getAttribute('href')).toBe('/habitations/H2?km=5')
  expect(await within(await section('Works')).findByText('Sample A')).toBeTruthy()
  village.facilities = []
})

test('a village outside the area shows one clear message', async () => {
  replies['/habitations/H1'] = () => new Response('{}', { status: 403 })
  open()
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Works' })).toBeNull()
})

test('a field check needs a finding, a note and a confirmation, and keeps the text if it fails', async () => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false }
  replies['POST /habitations/H1/access-decision'] = () => new Response('{}', { status: 403 })
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Record a field check' }))
  const save = () => screen.getAllByRole('button', { name: 'Save field check' })
  expect(save()[0]?.matches(':disabled')).toBe(true)
  await userEvent.click(screen.getByRole('radio', { name: 'Confirmed unconnected' }))
  await userEvent.type(screen.getByRole('textbox', { name: /^Note/ }), 'Seen on foot')
  await userEvent.click(save()[0] as HTMLElement)
  expect(sent).toEqual([])
  await userEvent.click(save().at(-1) as HTMLElement)
  expect(await screen.findByText(/^Not saved\./)).toBeTruthy()
  expect(sent).toEqual([{ path: '/habitations/H1/access-decision', body: { access: 'Confirmed unconnected', note: 'Seen on foot' } }])
  expect((screen.getByRole('textbox', { name: /^Note/ })) as HTMLTextAreaElement).toHaveProperty('value', 'Seen on foot')
})

test('no permission: no field check button', async () => {
  replies['/habitations/H1'] = () => ({ ...village, canDecideAccess: false })
  open()
  await screen.findByText('Needs field check')
  expect(screen.queryByRole('button', { name: 'Record a field check' })).toBeNull()
})

test('the distance goes into the URL', async () => {
  const router = open()
  await userEvent.click(await screen.findByRole('radio', { name: '10 km' }))
  await waitFor(() => expect(router.state.location.search).toBe('?km=10'))
  expect(await section('Status of works within 10 km')).toBeTruthy()
})

test('order: halted or overdue, then nearest, with an unknown distance last', () => {
  const order = urgentFirst([item('far', { straightMetres: 9 }), item('unknown', { straightMetres: null }), item('late', { isOverdue: true, straightMetres: 99 }), item('near', { straightMetres: 1 })])
  expect(order.map(({ id }) => id)).toEqual(['late', 'near', 'far', 'unknown'])
})

test('the circle on the map has the right size', () => {
  const outline = circleOutline({ centre: { latitude: 0, longitude: 0 }, km: 10 })
  expect(Math.max(...outline.map(([, y]) => y)) * 111.195).toBeCloseTo(10, 2)
  expect(outline[0]).toEqual(outline.at(-1))
})

test('who is in charge: a number can be called, and a missing number says so', async () => {
  replies['/habitations/H1/nearby?km=5'] = () => ({ counts: { ...none, inProgress: 1 }, total: 1, nextCursor: null, items: [item('A', { people: { ...nobody, ea: { name: 'Sample EA', phone: '+91 00000 00000' }, dee: { name: 'Sample DEE', phone: null } } })] })
  open()
  const part = await section('Who is in charge')
  expect((await within(part).findByRole('link', { name: /Call Sample EA/ })).getAttribute('href')).toBe('tel:+910000000000')
  expect(part.textContent).toContain('Sample DEEPhone: Not recorded')
  expect(part.textContent).toContain('ContractorNot recorded')
})
