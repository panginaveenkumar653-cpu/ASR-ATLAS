import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApp } from '../src/app.js'
import { createUser, openDb } from '../src/db.js'

const PASSWORD = 'made-up-test-password'
const db = openDb(':memory:')
let server
let base

before(async () => {
  await createUser(db, { username: 'Tester', name: 'Test Person', role: 'engineer', password: PASSWORD, areas: [{ mandal: 'M1', gp: null }] })
  await new Promise((done) => { server = createApp(db).listen(0, '127.0.0.1', done) })
  base = `http://127.0.0.1:${server.address().port}/api/v1`
})
after(() => { server.close(); server.closeAllConnections() })

const signIn = (username, password, headers = { 'X-ASR-Atlas': '1' }) => fetch(`${base}/session`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ username, password }),
})
const cookieOf = (response) => response.headers.get('set-cookie').split(';')[0]

test('sign in, read the session, sign out', async () => {
  const response = await signIn('tester', PASSWORD)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/)
  const user = await response.json()
  assert.deepEqual({ ...user, userId: 'x' }, { userId: 'x', name: 'Test Person', role: 'engineer', allAreas: false, areas: [{ mandal: 'M1', gp: null }] })

  const Cookie = cookieOf(response)
  const session = await fetch(`${base}/session`, { headers: { Cookie } })
  assert.deepEqual(await session.json(), user)
  assert.equal(session.headers.get('cache-control'), 'no-store')
  assert.equal((await fetch(`${base}/my/works`, { headers: { Cookie } })).status, 404)

  assert.equal((await fetch(`${base}/session`, { method: 'DELETE', headers: { Cookie } })).status, 403)
  assert.equal((await fetch(`${base}/session`, { method: 'DELETE', headers: { Cookie, 'X-ASR-Atlas': '1' } })).status, 204)
  assert.equal((await fetch(`${base}/session`, { headers: { Cookie } })).status, 401)
})

test('no session gives 401 everywhere', async () => {
  assert.equal((await fetch(`${base}/session`)).status, 401)
  assert.equal((await fetch(`${base}/staff`)).status, 401)
})

test('an expired session gives 401', async () => {
  const Cookie = cookieOf(await signIn('tester', PASSWORD))
  db.prepare('UPDATE sessions SET expires_at = 1').run()
  assert.equal((await fetch(`${base}/session`, { headers: { Cookie } })).status, 401)
})

test('a new sign-in ends the old session', async () => {
  const Cookie = cookieOf(await signIn('tester', PASSWORD))
  await signIn('tester', PASSWORD, { 'X-ASR-Atlas': '1', Cookie })
  assert.equal((await fetch(`${base}/session`, { headers: { Cookie } })).status, 401)
})

test('missing header, bad body and repeated guesses are refused', async () => {
  assert.equal((await signIn('tester', PASSWORD, {})).status, 403)
  assert.equal((await signIn('tester', '')).status, 400)
  const guesses = await Promise.all(Array.from({ length: 7 }, () => signIn('tester', 'wrong')))
  assert.deepEqual(guesses.map((guess) => guess.status).sort(), [401, 401, 401, 401, 401, 429, 429])
  assert.equal((await signIn('nobody', 'wrong')).status, 401)
})
