// Proposals, road damage and data quality. The replies are invented and used only by tests.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { makeDamage, makeProposal, makeQuality } from '../../../e2e/fakeField'
import { snapToLine } from '../../lib/snap'
import { routes } from '../../routes/routes'
import AuthProvider from '../auth/AuthProvider'
import { checkOf, damageSchema, stretchText } from '../damage/model'

let me: { id: string; role: string }
let replies: Record<string, () => unknown>
let sent: { path: string; body: unknown }[]
const listOf = (items: unknown[]) => ({ items, total: items.length, nextCursor: null })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false }
  me = { id: 'u1', role: 'AE_AEE' }; sent = []
  const quality = makeQuality()
  replies = {
    '/config': () => ({ releaseVersion: 'r1', cutOffDate: null }),
    '/filters': () => ({ mandal: [{ value: 'm1', label: 'Mandal one' }, { value: 'm2', label: 'Mandal two' }], gp: [{ value: 'g1', label: 'GP one', mandal: 'm1' }, { value: 'g2', label: 'GP two', mandal: 'm2' }], officer: [{ value: 'o1', label: 'Owner one' }], passability: [{ value: 'p1', label: 'From the server' }] }),
    '/atlas/map?mandal=m1&layers=habitations': () => ({ type: 'FeatureCollection', features: [] }), '/atlas/map?layers=habitations': () => ({ type: 'FeatureCollection', features: [] }),
    '/proposals': () => listOf([]), 'POST /proposals': () => ({}), 'POST /proposals/check': () => ({ items: [] }),
    '/damage-records?state=not_closed': () => listOf([]),
    ...Object.fromEntries(Object.entries(quality).map(([name, items]) => [`/data-quality/${name}`, () => listOf(items)])),
  }
  vi.stubGlobal('fetch', vi.fn(async (address: string, init: RequestInit = {}) => {
    const path = address.replace(/^.*\/api\/v1/, '')
    if (path === '/me') return json({ ...me, name: 'Sample', jurisdiction: null })
    if (init.method === 'POST') sent.push({ path, body: init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init.body)) })
    const reply = replies[(init.method === 'POST' ? 'POST ' : '') + path]?.()
    return reply instanceof Response ? reply : json(reply ?? {}, reply ? 200 : 404)
  }))
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (done: (position: object) => void) => done({ coords: { latitude: 0.5, longitude: 0.25, accuracy: 8.6 } }) } })
})
const open = (path: string) => render(<AuthProvider><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></AuthProvider>)
const click = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }))
const confirm = async (name: string) => userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }))
const isDisabled = (name: string) => screen.getByRole('button', { name }).hasAttribute('disabled')
const posted = (path: string) => sent.filter((each) => each.path === path).map(({ body }) => body)

async function fillProposal() {
  open('/proposals')
  await click('Propose a habitation')
  await userEvent.type(await screen.findByLabelText('Name of the habitation'), 'New place')
  await userEvent.selectOptions(screen.getByLabelText('Mandal'), 'm1')
  await userEvent.selectOptions(screen.getByLabelText('Gram panchayat'), 'g1')
  await userEvent.type(screen.getByLabelText('Reason for this proposal'), 'Seen on a visit')
  await click(/device’s location/)
}
const twin = { id: 'H1', kind: 'village', name: 'Old place', gp: 'GP one', mandal: 'Mandal one', distanceMetres: 240 }

test('each possible duplicate needs an answer, and "Different place" needs a reason', async () => {
  replies['POST /proposals/check'] = () => ({ items: [twin, { ...twin, id: 'P7', kind: 'proposal', name: 'Other', distanceMetres: null }] })
  await fillProposal()
  expect(screen.getByText('This device’s location, within 9 m')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Save proposal' })).toBeNull()
  await click('Check for duplicates')
  const items = within(await screen.findByRole('list', { name: 'Possible duplicates' })).getAllByRole('listitem')
  expect(items[0]?.textContent).toContain('Old place240 m away · GP one GP')
  expect(items[1]?.textContent).toContain('(proposed, not approved)Not recorded away')
  const [first, second] = screen.getAllByLabelText('Different place')
  if (!first || !second) throw new Error('No choices')
  await userEvent.click(first)
  expect(isDisabled('Save proposal')).toBe(true)
  await userEvent.click(second)
  expect(isDisabled('Save proposal')).toBe(true)
  await userEvent.type(screen.getByLabelText(/How do you know/), 'Across the river')
  await click('Save proposal')
  await screen.findByText('Proposal saved. It now waits for an officer.')
  expect(posted('/proposals')).toEqual([{ name: 'New place', mandal: 'm1', gp: 'g1', latitude: 0.5, longitude: 0.25, locationSource: 'device', accuracyMetres: 8.6, households: null, reason: 'Seen on a visit', differentFrom: [{ kind: 'village', id: 'H1' }, { kind: 'proposal', id: 'P7' }], differentReason: 'Across the river' }])
})

test('changing the details cancels the check, and a failed check does not allow saving', async () => {
  await fillProposal()
  await click('Check for duplicates')
  await screen.findByRole('button', { name: 'Save proposal' })
  await userEvent.type(screen.getByLabelText('Name of the habitation'), ' 2')
  expect(screen.queryByRole('button', { name: 'Save proposal' })).toBeNull()
  replies['POST /proposals/check'] = () => json({}, 503)
  await click('Check for duplicates')
  expect((await screen.findByText(/Duplicates could not be checked/)).textContent).toContain('nothing can be saved yet')
  expect(screen.queryByRole('button', { name: 'Save proposal' })).toBeNull()
})

test('a duplicate that appears after the check is shown, not saved', async () => {
  replies['POST /proposals'] = () => { replies['POST /proposals/check'] = () => ({ items: [twin] }); return json({}, 409) }
  await fillProposal()
  await click('Check for duplicates')
  await click('Save proposal')
  expect(await screen.findByRole('list', { name: 'Possible duplicates' })).toBeTruthy()
  expect(screen.getByText(/The server found a possible duplicate/)).toBeTruthy()
})

test('a proposal says it is not counted; a decision needs a note; a second decision is reported', async () => {
  let stored = makeProposal({ differentFrom: [{ id: 'H1', kind: 'village', name: 'Old place', gp: null, distanceMetres: 240 }], differentReason: 'Across the river' })
  replies['/proposals'] = () => listOf([stored])
  replies['POST /proposals/P1/decision'] = () => { stored = makeProposal({ state: 'Rejected', decision: { note: 'Other note', decidedBy: 'Other officer', decidedAt: '2026-12-31T06:00:00Z' } }); return json({}, 409) }
  open('/proposals')
  expect(await screen.findByText('Waiting for an officer. Not in official counts.')).toBeTruthy()
  expect(screen.getByText(/Across the river/)).toBeTruthy()
  await click('Approve')
  expect(isDisabled('Approve')).toBe(true)
  await userEvent.type(screen.getByLabelText('Note'), 'Fine')
  await click('Approve')
  await confirm('Approve')
  expect(await screen.findByText(/another officer changed this record first/)).toBeTruthy()
  expect((await screen.findByText(/by Other officer/)).textContent).toContain('Rejected')
  expect(posted('/proposals/P1/decision')).toEqual([{ decision: 'approve', note: 'Fine' }])
})

test('a tap moves to the nearest point of the road, also on a road of several lines', () => {
  expect(snapToLine({ type: 'LineString', coordinates: [[0, 0], [1, 0]] }, { longitude: 0.4, latitude: 0.2 })).toEqual({ longitude: 0.4, latitude: 0 })
  expect(snapToLine({ type: 'LineString', coordinates: [[0, 0], [1, 0]] }, { longitude: 3, latitude: 0 })).toEqual({ longitude: 1, latitude: 0 })
  expect(snapToLine({ type: 'MultiLineString', coordinates: [[[0, 0], [1, 0]], [[0, 1], [1, 1]]] }, { longitude: 0.5, latitude: 0.9 })?.latitude).toBe(1)
  expect(snapToLine({ type: 'Point', coordinates: [0, 0] }, { longitude: 0, latitude: 0 })).toBeNull()
})

test('the person who repaired it cannot check it', () => {
  const repair = { id: 'x1', note: 'Pipe', photos: [], repairedBy: { id: 'u1', name: 'A' }, repairedAt: null, check: null }
  const damage = damageSchema.parse(makeDamage({ state: 'Repaired, awaiting check', repairs: [repair] }))
  expect(checkOf(damage, 'u1')?.refusal).toContain('You repaired this')
  expect(checkOf(damage, 'u2')).toEqual({ repairId: 'x1', refusal: null })
  expect(checkOf({ ...damage, canVerify: false }, 'u2')?.refusal).toContain('An officer')
  expect(checkOf(damageSchema.parse(makeDamage()), 'u2')).toBeNull()
  expect(stretchText(damage)).toBe('km 1.200 to km 1.500')
})

test('damage by chainage, with passability from the server and photos sent first', async () => {
  replies['/search?q=road'] = () => ({ items: [{ kind: 'work', id: 'no', workId: null, name: 'A work', type: null, villages: null, gp: null, mandal: null, status: null, sourceStatus: null, access: null }, { kind: 'road', id: 'R1', workId: null, name: 'Some road', type: 'BT', villages: null, gp: null, mandal: null, status: null, sourceStatus: null, access: null }] })
  replies['POST /damage-records'] = () => ({})
  let isUp = false
  replies['POST /field/photos'] = () => (isUp ? { id: 'ph1' } : json({}, 503))
  open('/damage')
  await click('Record damage')
  await userEvent.type(await screen.findByLabelText('Search the road'), 'road')
  await userEvent.click(within(await screen.findByRole('listbox')).getByRole('option'))
  expect(screen.getByLabelText('Start and end on the map').hasAttribute('disabled')).toBe(true) // this road has no line
  await userEvent.type(screen.getByLabelText(/^Start, in km/), '1.2')
  await userEvent.type(screen.getByLabelText('End, in km'), '1')
  expect(screen.getByText('The end must be further along than the start.')).toBeTruthy()
  await userEvent.type(screen.getByLabelText('End, in km'), '.55')
  expect(screen.getByText('km 1.200 to km 1.550')).toBeTruthy()
  await userEvent.type(screen.getByLabelText('What is damaged?'), 'Edge gone')
  await userEvent.selectOptions(screen.getByLabelText('Passability'), 'From the server')
  await userEvent.selectOptions(screen.getByLabelText('Who must repair it?'), 'o1')
  fireEvent.change(screen.getByLabelText('Deadline'), { target: { value: '2099-01-10' } })
  const file = new File(['x'], 'one.jpg', { type: 'image/jpeg' })
  await userEvent.upload(screen.getByLabelText('Photos of the damage'), file)
  expect(await screen.findByText(/one.jpg was not sent/)).toBeTruthy()
  isUp = true
  await userEvent.upload(screen.getByLabelText('Photos of the damage'), file)
  await screen.findByRole('list', { name: 'Photos sent' })
  await click('Save damage record')
  await screen.findByText('Damage record saved.')
  expect(posted('/damage-records')).toEqual([{ roadId: 'R1', fromChainageMetres: 1200, toChainageMetres: 1550, description: 'Edge gone', passability: 'p1', ownerId: 'o1', deadline: '2099-01-10', photoIds: ['ph1'] }])
})

test('each tab has its own count; one that fails says so and does not show 0', async () => {
  me.role = 'ADMIN'
  replies['/data-quality/note-values'] = () => json({}, 404)
  open('/data-quality')
  await waitFor(() => expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Repeated IDs: 1', 'Duplicate road lines: 1', 'Missing road names: 3', 'Works not matched to a village: 2', 'Unmapped records: 2', 'Values extracted from notes: count not available']))
  screen.getByRole('tab', { name: /Repeated/ }).focus()
  await userEvent.keyboard('{ArrowRight}')
  expect(await screen.findByText(/not added twice until officials confirm/)).toBeTruthy()
  expect(document.activeElement?.textContent).toContain('Duplicate road lines')
})

test('a link is only suggested, and a correction sends the old value, the new value and the reason', async () => {
  me.role = 'ADMIN'
  replies['POST /data-quality/unmatched-works/f/decision'] = () => ({})
  replies['POST /data-quality/note-values/j/decision'] = () => ({})
  const { unmount } = open('/data-quality?check=unmatched-works')
  expect(await screen.findByText(/640 m/)).toBeTruthy()
  expect(screen.getByText('No nearby village is suggested.')).toBeTruthy()
  expect(sent).toEqual([])
  await click('Confirm the link')
  await userEvent.type(screen.getByLabelText('Reason'), 'Site map')
  await click('Confirm the link')
  expect(screen.getByRole('dialog').textContent).toContain('Link to: SAMPLE village 5')
  await confirm('Confirm the link')
  await waitFor(() => expect(posted('/data-quality/unmatched-works/f/decision')).toEqual([{ decision: 'confirm', oldValue: null, newValue: 'H5', reason: 'Site map' }]))
  unmount()
  open('/data-quality?check=note-values')
  await click('Correct the value')
  await userEvent.type(screen.getByLabelText('Right value'), '4.6 km')
  await userEvent.type(screen.getByLabelText('Reason'), 'Measured')
  await click('Correct the value')
  await confirm('Correct the value')
  await waitFor(() => expect(posted('/data-quality/note-values/j/decision')).toEqual([{ decision: 'correct', oldValue: '4.2 km', newValue: '4.6 km', reason: 'Measured' }]))
})
