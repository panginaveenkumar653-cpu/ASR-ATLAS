// The replies below are invented and used only by these tests.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { request, setSignedOutHandler } from '../../api/client'
import type { Role } from '../../api/session'
import { routes } from '../../routes/routes'
import AuthProvider from './AuthProvider'
import { z } from 'zod'

type Reply = Response | Promise<Response>
interface Call { path: string; method: string; body: unknown; headers: Headers }
let calls: Call[]
let server: Record<string, (call: Call) => Reply>

const json = (body: unknown, status = 200, headers?: HeadersInit) => new Response(JSON.stringify(body), { status, ...(headers && { headers }) })
const fail = (status: number) => () => json({ code: 'SAMPLE', message: 'Sample', requestId: 'req-1' }, status)
const me = (role: Role, id = 'u1') => () => json({ id, name: `Sample ${id}`, role, jurisdiction: null })
const count = (key: string) => calls.filter(({ method, path }) => `${method} ${path}` === key).length

beforeEach(() => {
  calls = []
  server = {
    'GET /me': me('DISTRICT_OFFICER'),
    'GET /config': () => json({ releaseVersion: 'sample-1', cutOffDate: '2026-12-31', reportingWeek: {} }),
    'POST /auth/login': () => new Response(null, { status: 204 }),
    'POST /auth/refresh': fail(401),
    'POST /auth/logout': () => new Response(null, { status: 204 }),
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const call = { path: url.replace('/api/v1', ''), method: init.method ?? 'GET', headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) as unknown : null }
    calls.push(call)
    expect(init.credentials).toBe('include')
    return (server[`${call.method} ${call.path}`] ?? fail(404))(call)
  }))
})

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>)
  return { router, address: () => router.state.location.pathname + router.state.location.search }
}
async function signIn() {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Username'), 'sample')
  await user.type(screen.getByLabelText('Password'), 'sample-pass')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

test('401 with a good refresh: one refresh, then the same request again, and the page opens', async () => {
  let hasSession = false
  server['GET /me'] = () => (hasSession ? me('EE')() : fail(401)())
  server['POST /auth/refresh'] = () => { hasSession = true; return new Response(null, { status: 204 }) }
  const { address } = open('/works/w1')
  await screen.findByRole('heading', { name: 'Work' })
  expect([count('GET /me'), count('POST /auth/refresh')]).toEqual([2, 1])
  expect(address()).toBe('/works/w1')
})

test('401 with a failed refresh: login, then back to the same page and filters', async () => {
  let hasSession = false
  server['GET /me'] = () => (hasSession ? me('EE')() : fail(401)())
  server['POST /auth/login'] = () => { hasSession = true; return new Response(null, { status: 204 }) }
  const { address } = open('/dashboard?mandal=m1')
  await signIn()
  await screen.findByRole('heading', { name: 'Dashboard' })
  expect(address()).toBe('/dashboard?mandal=m1')
  expect(calls.find(({ path }) => path === '/auth/login')?.body).toEqual({ username: 'sample', password: 'sample-pass' })
  expect(localStorage.length + sessionStorage.length).toBe(0)
})

test('a session that ends while working goes to login with a reason', async () => {
  server['GET /config'] = fail(401)
  const { address } = open('/works/w1')
  expect(await screen.findByText(/Your session has ended/)).toBeTruthy()
  expect(address()).toBe('/login')
})

test('ten requests that get 401 together share one refresh', async () => {
  let isFresh = false
  server['GET /x'] = () => (isFresh ? json(1) : fail(401)())
  server['POST /auth/refresh'] = async () => { await Promise.resolve(); isFresh = true; return json({}) }
  const results = await Promise.all(Array.from({ length: 10 }, () => request('/x', { schema: z.number() })))
  expect(results).toEqual(Array(10).fill(1))
  expect(count('POST /auth/refresh')).toBe(1)
})

test('a 401 after a good refresh is not tried a third time', async () => {
  const signedOut = vi.fn()
  setSignedOutHandler(signedOut)
  server['GET /x'] = fail(401)
  server['POST /auth/refresh'] = () => json({})
  await expect(request('/x', { schema: z.number() })).rejects.toMatchObject({ kind: 'signedOut' })
  expect([count('GET /x'), count('POST /auth/refresh'), signedOut.mock.calls.length]).toEqual([2, 1, 1])
})

test('a refresh that fails because the server is down does not sign the user out', async () => {
  const signedOut = vi.fn()
  setSignedOutHandler(signedOut)
  server['GET /x'] = fail(401)
  server['POST /auth/refresh'] = fail(503)
  await expect(request('/x', { schema: z.number() })).rejects.toMatchObject({ kind: 'unreachable' })
  expect(signedOut).not.toHaveBeenCalled()
})

test('a CSRF token sent with the login reply is used for the next write', async () => {
  let hasSession = false
  server['GET /me'] = () => (hasSession ? me('EE')() : fail(401)())
  server['POST /auth/login'] = () => { hasSession = true; return json({}, 200, { 'X-CSRF-Token': 'token-2' }) }
  open('/')
  await signIn()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
  await waitFor(() => expect(calls.find(({ path }) => path === '/auth/logout')?.headers.get('X-CSRF-Token')).toBe('token-2'))
})

test('a wrong password is explained and never refreshed', async () => {
  server['GET /me'] = fail(401)
  server['POST /auth/login'] = fail(401)
  open('/')
  await screen.findByLabelText('Username')
  const before = count('POST /auth/refresh')
  await signIn()
  expect(await screen.findByText('The username or password is not correct.')).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('Password').value).toBe('')
  expect(count('POST /auth/refresh')).toBe(before)
})

test('sign-out sends the CSRF token, and the next user starts with empty data on the start page', async () => {
  server['GET /me'] = (() => json({ id: 'u1', name: 'Sample u1', role: 'DISTRICT_OFFICER', jurisdiction: null }, 200, { 'X-CSRF-Token': 'token-1' }))
  const { address } = open('/data-quality')
  await screen.findByText(/sample-1/)
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  await screen.findByLabelText('Username')
  expect(calls.find(({ path }) => path === '/auth/logout')?.headers.get('X-CSRF-Token')).toBe('token-1')
  expect(screen.queryByText('Sample u1')).toBeNull()

  server['GET /me'] = me('EA', 'u2')
  server['GET /config'] = () => new Promise(() => {}) // never answers, so any old value would show
  await signIn()
  await screen.findByText('Sample u2')
  expect(screen.queryByText(/sample-1/)).toBeNull()
  expect(address()).toBe('/')
})

test('if the server does not confirm the sign-out, the page says so and stays that way', async () => {
  server['POST /auth/logout'] = fail(500)
  open('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
  expect(await screen.findByText('You may still be signed in')).toBeTruthy()
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await new Promise((done) => { setTimeout(done, 20) }) })
  expect(screen.queryByText('Sample u1')).toBeNull()
  server['POST /auth/logout'] = () => json({})
  await userEvent.click(screen.getByRole('button', { name: 'Sign out again' }))
  expect(await screen.findByLabelText('Username')).toBeTruthy()
})

test.each<[Role, string[]]>([
  ['EA', ['Atlas', 'Proposals', 'Damage']],
  ['AE_AEE', ['Atlas', 'Dashboard', 'Access priority', 'Proposals', 'Damage']],
  ['ADMIN', ['Atlas', 'Dashboard', 'Access priority', 'Proposals', 'Damage', 'Data quality']],
])('%s sees only its own menu', async (role, labels) => {
  server['GET /me'] = me(role)
  open('/')
  const menu = await screen.findByRole('navigation', { name: 'Main' })
  expect([...menu.querySelectorAll('a')].map((link) => link.textContent)).toEqual(labels)
})

test('a screen for another role is refused in the agreed words, with no Retry', async () => {
  server['GET /me'] = me('EA')
  open('/data-quality')
  expect(await screen.findByText('You do not have access to this record')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
})

test('API off: an error with Retry, which works once the API is back', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  open('/')
  expect(await screen.findByText('Cannot reach the server')).toBeTruthy()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/me') ? me('EE')() : json({ releaseVersion: null, cutOffDate: null }))))
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('heading', { name: 'Atlas' })).toBeTruthy()
  await waitFor(() => expect(screen.getByText(/Data release:/).textContent).toBe('Data release: Not recorded'))
})

test('a reply in the wrong shape is refused, not shown', async () => {
  server['GET /me'] = () => json({ id: 7, role: 'KING' })
  open('/')
  expect(await screen.findByText('Unexpected reply from the server')).toBeTruthy()
})

test('another user in another tab: this tab changes to that user', async () => {
  open('/')
  await screen.findByText('Sample u1')
  server['GET /me'] = me('EA', 'u2')
  const tab = new BroadcastChannel('asr-atlas-session')
  await act(async () => { tab.postMessage('changed') })
  expect(await screen.findByText('Sample u2')).toBeTruthy()
  expect(screen.queryByText('Sample u1')).toBeNull()
  tab.close()
})
