// The replies below are made-up samples used only by tests. The app never loads them.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import App from '../App.jsx'

const reply = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status })
const refuse = (status) => () => reply({}, status)
const officer = { userId: 'U1', name: 'Officer one', role: 'officer', allAreas: true, areas: [] }
const engineer = { userId: 'U2', name: 'Engineer two', role: 'engineer', allAreas: false, areas: [{ mandal: 'Mandal one', gp: null }] }
const other = { ...engineer, userId: 'U3', name: 'Engineer three' }
const work = { stableId: 'R1', recordKind: 'road', name: 'Private road', type: 'BT', villages: ['V'], officers: [] }
const myWorks = { total: 1, rows: [{ ...work, nextDueDate: '2027-01-04', reportState: 'overdue' }] }

let calls
let routes
function open(path, given) {
  calls = []
  routes = given
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options.method} ${url.replace('/api/v1', '').split('?')[0]}`
    calls.push({ key, ...options })
    const route = routes[key]
    if (!route) return reply({}, 404)
    return typeof route === 'function' ? route(options) : reply(route)
  }))
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}
const called = (key) => calls.filter((call) => call.key === key)
async function signIn() {
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: ' sample ' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'sample-pass' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

test('signed out: the page asks for nothing but the session, then opens after sign-in', async () => {
  open('/works/R1', { 'GET /session': refuse(401), 'POST /session': engineer, 'GET /works/R1': work })
  await screen.findByRole('heading', { name: 'Sign in' })
  expect(screen.queryByText(/session has ended/)).toBeNull()
  expect(new Set(calls.map(({ key }) => key))).toEqual(new Set(['GET /session']))
  await signIn()
  expect(await screen.findByRole('heading', { name: 'Private road' })).toBeTruthy()
  const [sent] = called('POST /session')
  expect(JSON.parse(sent.body)).toEqual({ username: 'sample', password: 'sample-pass' })
  expect(sent.headers['X-ASR-Atlas']).toBe('1')
  expect(localStorage.length + sessionStorage.length).toBe(0)
})

test('a wrong password is explained and the password is cleared', async () => {
  open('/', { 'GET /session': refuse(401), 'POST /session': refuse(401) })
  await signIn()
  expect(await screen.findByText('The username or password is not correct.')).toBeTruthy()
  expect(screen.getByLabelText('Password').value).toBe('')
})

test('an engineer starts at My works with due date and report state, and a short menu', async () => {
  open('/', { 'GET /session': engineer, 'GET /my/works': myWorks })
  expect(await screen.findByText('Overdue')).toBeTruthy()
  expect(screen.getByText('4 Jan 2027')).toBeTruthy()
  expect(screen.getByText(/Mandal one \(whole mandal\)/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'My works' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Staff and assignments' })).toBeNull()
})

test.each(['/staff', '/staff/U1', '/reconciliation', '/data-quality/unnamed-roads', '/proposals/new'])(
  'an engineer who types %s is refused before any data is requested', async (path) => {
    open(path, { 'GET /session': engineer })
    expect(await screen.findByRole('heading', { name: 'Access refused' })).toBeTruthy()
    expect(new Set(calls.map(({ key }) => key))).toEqual(new Set(['GET /session']))
  })

test('a work in another area is refused by the server and nothing of it is shown', async () => {
  open('/works/R9', { 'GET /session': engineer, 'GET /works/R9': refuse(403) })
  expect(await screen.findByRole('heading', { name: 'Access refused' })).toBeTruthy()
  expect(screen.queryByText('Responsible now')).toBeNull()
})

test('a refusal in one part of a page removes the whole page', async () => {
  open('/staff/U2', { 'GET /session': officer, 'GET /staff/U2': { ...engineer, areaAssignments: [], workAssignments: [] }, 'GET /staff/U2/history': refuse(403) })
  expect(await screen.findByRole('heading', { name: 'Access refused' })).toBeTruthy()
  expect(screen.queryByText('Engineer two')).toBeNull()
})

test('an expired session removes the data and asks for sign-in; the next user sees only their own', async () => {
  open('/my-works', { 'GET /session': engineer, 'GET /my/works': myWorks })
  await screen.findByText('Private road')
  routes = { 'GET /session': refuse(401), 'POST /session': other, 'GET /my/works': { total: 0, rows: [] } }
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(await screen.findByText(/session has ended/)).toBeTruthy()
  expect(screen.queryByText('Private road')).toBeNull()
  await signIn()
  expect(await screen.findByText('Engineer three')).toBeTruthy()
  expect(await screen.findByText('No records')).toBeTruthy()
  expect(screen.queryByText('Private road')).toBeNull()
})

test('a different user signed in from another tab replaces the screen', async () => {
  open('/my-works', { 'GET /session': engineer, 'GET /my/works': myWorks })
  await screen.findByText('Private road')
  routes = { 'GET /session': other, 'GET /my/works': { total: 0, rows: [] } }
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(await screen.findByText('Engineer three')).toBeTruthy()
  expect(screen.queryByText('Private road')).toBeNull()
})

test('sign-out clears the screen, and says so if the server did not confirm', async () => {
  open('/my-works', { 'GET /session': engineer, 'GET /my/works': myWorks, 'DELETE /session': refuse(503) })
  await screen.findByText('Private road')
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(await screen.findByText('You may still be signed in')).toBeTruthy()
  expect(screen.queryByText('Private road')).toBeNull()
  routes['DELETE /session'] = refuse(204)
  fireEvent.click(screen.getByRole('button', { name: 'Sign out again' }))
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
})

const person = {
  userId: 'U2', name: 'Engineer two', role: 'engineer',
  areaAssignments: [{ assignmentId: 'A1', kind: 'area', area: { mandal: 'Mandal one', gp: null }, assignedAt: '2027-01-01T04:30:00Z', assignedBy: 'Officer one' }],
  workAssignments: [],
}
const staffRoutes = {
  'GET /session': officer, 'GET /staff/U2': person,
  'GET /staff/U2/history': { total: 1, rows: [{ historyId: 'X1', happenedAt: '2027-01-01T04:30:00Z', action: 'assigned', kind: 'area', area: { mandal: 'Mandal one', gp: null }, changedBy: 'Officer one', reason: 'First posting' }] },
  'GET /atlas/filter-options': { filters: { mandal: [{ value: 'M1', label: 'Mandal one' }], gp: [] } },
}

test('assigning a work needs a reason, sends no date, and reloads the history', async () => {
  open('/staff/U2', { ...staffRoutes, 'GET /works/search': { items: [work] }, 'POST /staff/U2/assignments': {} })
  expect(await screen.findByText('First posting')).toBeTruthy()
  const before = called('GET /staff/U2/history').length
  fireEvent.change(await screen.findByRole('combobox', { name: 'Find a work by name or ID' }), { target: { value: 'priv' } })
  fireEvent.click(await screen.findByRole('option', { name: /Private road/ }))
  const add = screen.getByRole('button', { name: 'Add assignment' })
  expect(add.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'New posting' } })
  fireEvent.click(add)
  expect(await screen.findByText(/Assignment added/)).toBeTruthy()
  expect(JSON.parse(called('POST /staff/U2/assignments')[0].body)).toEqual({ requestId: expect.stringMatching(/^[0-9a-f]{32}$/), kind: 'work', stableId: 'R1', reason: 'New posting' })
  await waitFor(() => expect(called('GET /staff/U2/history').length).toBeGreaterThan(before))
})

test('ending an assignment needs a reason and is a new entry, not a delete', async () => {
  open('/staff/U2', { ...staffRoutes, 'POST /assignments/A1/end': {} })
  fireEvent.click(await screen.findByRole('button', { name: 'End this assignment' }))
  const end = screen.getByRole('button', { name: 'End assignment' })
  expect(end.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Reason for ending'), { target: { value: 'Transferred' } })
  fireEvent.click(end)
  expect(await screen.findByText(/stays in the history/)).toBeTruthy()
  expect(calls.some(({ key }) => /^(DELETE|PUT|PATCH)/.test(key))).toBe(false)
})
