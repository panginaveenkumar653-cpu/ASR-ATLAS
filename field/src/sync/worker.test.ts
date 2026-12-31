import { createClient, login } from '../api/client'
import { emptyForm } from '../report/form'
import { openStore } from '../storage/database'
import { createKeeper } from '../storage/secrets'
import type { Store } from '../storage/store'
import { phone } from '../test/phone'
import { samplePayload, samplePhoto, saveSample } from '../test/report'
import { makeServer } from '../test/server'
import { createSync, delayMs, type Sync } from './worker'

const API = 'https://api.invalid/api/v1'
let server: ReturnType<typeof makeServer>
let store: Store
let sync: Sync
let clock: number
let sent: number
const syncs: Sync[] = []
const make = async () => {
  const keeper = createKeeper(await login(API, 'ravi', 'right'), () => {})
  const client = createClient(API, keeper)
  const made = createSync({ store, getClient: () => client, onChange: () => {}, onSent: () => { sent += 1 }, now: () => clock })
  syncs.push(made)
  return made
}
beforeEach(async () => {
  phone.reset()
  server = makeServer()
  global.fetch = server.fetch as unknown as typeof fetch
  clock = Date.parse('2026-12-31T06:00:00Z')
  sent = 0
  store = await openStore('u1')
  sync = await make()
})
afterEach(async () => { syncs.splice(0).forEach((one) => one.stop()); await store.close(); phone.remove() })
const states = async () => Object.fromEntries((await store.listReports()).map(({ id, state }) => [id, state]))
const calls = (path: string) => server.asked.filter((one) => one.path === path).length

test('photos go first, then the report; both arrive whole, and only then the picture leaves the phone', async () => {
  await saveSample(store, 'r1')
  const order: string[] = []
  server.onSend = async (path) => { order.push(path); expect((await store.getPhotoFile('p-r1'))?.length).toBe(3); return null }
  await sync.run()
  expect(order).toEqual(['/field/photos', '/field/reports'])
  expect(Array.from(server.photos.get('p-r1')?.bytes ?? [])).toEqual([0xff, 0xd8, 2])
  expect(server.reports.get('r1')?.body).toMatchObject({ clientReportUuid: 'r1', workDone: 'SAMPLE work', clientPhotoUuids: ['p-r1'] })
  expect(await store.listReports()).toMatchObject([{ state: 'sent', serverId: 'report-1', sentAt: '2026-12-31T06:00:00.000Z' }])
  expect((await store.getPhotoFile('p-r1'))?.length).toBe(0)
  expect(sent).toBe(1)
})

test('LOCK: many calls at once, also from a second worker, send each report once', async () => {
  await saveSample(store, 'r1')
  const other = await make()
  await Promise.all([sync.run(), sync.run(), sync.run(false), sync.run()])
  await Promise.all([sync.run(), other.run()])
  expect([calls('/field/photos'), calls('/field/reports'), server.reports.size]).toEqual([1, 1, 1])
})
test('LOCK: calls in the middle of sending do not send it again', async () => {
  await saveSample(store, 'r1')
  const later: Promise<void>[] = []
  server.onSend = async () => { later.push(sync.run(), sync.run(false)); await new Promise((done) => setTimeout(done, 40)); return null }
  await sync.run()
  await Promise.all(later)
  expect([calls('/field/photos'), calls('/field/reports')]).toEqual([1, 1])
})
test('ONE TRANSACTION: if the save breaks halfway, there is no report, no queue entry, and the draft and photos are as before', async () => {
  await saveSample(store, 'r1') // its photo is taken
  await store.openDraft('W1', 'r22', emptyForm, '2026-12-31T06:00:00Z')
  await store.addPhoto(samplePhoto('p-new'), new Uint8Array([1]))
  await expect(store.saveReport(samplePayload('r22', ['p-new', 'p-r1']), emptyForm)).rejects.toMatchObject({ kind: 'conflict' })
  expect(await states()).toEqual({ r1: 'pending' })
  expect(await store.readyToSend(Infinity)).toEqual(['r1'])
  expect(await store.draftWorkIds()).toEqual(['W1'])
  expect((await store.listPhotos()).find(({ clientPhotoUuid }) => clientPhotoUuid === 'p-new')?.reportId).toBeNull()
})
test('LOCK: only one caller can claim a report', async () => {
  await saveSample(store, 'r1')
  expect((await Promise.all([store.claim('r1'), store.claim('r1'), store.claim('r1')])).filter(Boolean)).toHaveLength(1)
})
test('a report that is saved while another is on its way is sent in the same run', async () => {
  await saveSample(store, 'r1')
  let isFirst = true
  server.onSend = async (path) => { if (isFirst && path === '/field/reports') { isFirst = false; await saveSample(store, 'r22'); void sync.run() } return null }
  await sync.run()
  expect(await states()).toEqual({ r1: 'sent', r22: 'sent' })
})

test('RETRY: the answer is lost after the server saved. The same UUIDs are sent again, and there is one report', async () => {
  await saveSample(store, 'r1')
  let losses = 2
  server.onSend = () => (losses-- > 0 ? 'lost' : null)
  await sync.run() // the photo is saved there, the answer is lost
  expect(await states()).toEqual({ r1: 'pending' })
  await sync.run() // the same photo again; lost again
  await sync.run()
  expect(await states()).toEqual({ r1: 'sent' })
  losses = 0
  await saveSample(store, 'r22')
  server.onSend = (path) => (path === '/field/reports' && losses++ === 0 ? 'lost' : null)
  await sync.run()
  expect(server.reports.size).toBe(2) // it is there, but the phone does not know
  expect(await states()).toMatchObject({ r22: 'pending' })
  const photosBefore = calls('/field/photos')
  await sync.run()
  expect(await states()).toMatchObject({ r22: 'sent' })
  expect([server.reports.size, server.photos.size]).toEqual([2, 2])
  expect(calls('/field/photos')).toBe(photosBefore) // a confirmed photo is not sent again
})
test.each([500, 503, 429, 408])('RETRY: %i waits longer each time, and a tap does not wait', async (status) => {
  await saveSample(store, 'r1')
  server.onSend = () => new Response('{}', { status })
  await sync.run()
  const [first] = await store.listReports()
  expect(first).toMatchObject({ state: 'pending' })
  expect(first?.nextTryAt).toBeGreaterThanOrEqual(clock + 24_000)
  const before = calls('/field/photos')
  await sync.run(false) // by itself: too early
  expect(calls('/field/photos')).toBe(before)
  clock += 36_000
  await sync.run(false)
  expect(calls('/field/photos')).toBe(before + 1)
  expect((await store.listReports())[0]?.nextTryAt).toBeGreaterThanOrEqual(clock + 48_000)
  server.onSend = null
  await sync.run() // asked for: at once
  expect(await states()).toEqual({ r1: 'sent' })
})
test('the delays grow to half an hour and no further', () => {
  expect([1, 2, 3, 4, 20].map((attempts) => delayMs(attempts, 0.5) / 1000)).toEqual([30, 60, 120, 240, 1800])
})
test('a Wi-Fi login page is not a confirmation', async () => {
  await saveSample(store, 'r1')
  server.onSend = () => new Response('<html>Log in to this Wi-Fi</html>', { status: 200 })
  await sync.run()
  expect(await states()).toEqual({ r1: 'pending' })
  expect((await store.getPhotoFile('p-r1'))?.length).toBe(3)
})

test('STUCK: a report that was cut off while "Sending" goes back and is sent after a new start', async () => {
  await saveSample(store, 'r1')
  await store.claim('r1')
  await store.close()
  store = await openStore('u1') // the app was closed and opened
  expect(await states()).toEqual({ r1: 'sending' })
  sync = await make()
  await sync.run()
  expect(await states()).toEqual({ r1: 'sent' })
})

test('401: everything waits, nothing is lost, and it goes on after signing in', async () => {
  await saveSample(store, 'r1')
  await saveSample(store, 'r22')
  server.endSessions()
  await sync.run()
  expect(await states()).toEqual({ r1: 'pending', r22: 'pending' })
  expect(calls('/field/photos')).toBe(1) // it stopped at the first
  expect((await store.listReports()).every(({ nextTryAt, problem }) => nextTryAt === 0 && problem === null)).toBe(true)
  sync = await make() // signed in again
  await sync.run()
  expect(await states()).toEqual({ r1: 'sent', r22: 'sent' })
})

test('other 4xx: it stops with the reason, keeps everything, and does not hold up the others', async () => {
  await saveSample(store, 'r1')
  await saveSample(store, 'r22')
  let isFirst = true
  server.onSend = (path) => { if (path !== '/field/reports' || !isFirst) return null; isFirst = false; return new Response(JSON.stringify({ code: 'x', message: 'SAMPLE: progress is not possible', requestId: 'q' }), { status: 422 }) }
  await sync.run()
  expect(await states()).toEqual({ r1: 'failed', r22: 'sent' })
  expect((await store.listReports()).find(({ id }) => id === 'r1')?.problem).toEqual({ kind: 'invalid', message: 'SAMPLE: progress is not possible' })
  expect((await store.getPhotoFile('p-r1'))?.length).toBe(3)
  const before = server.asked.length
  await sync.run()
  expect(server.asked.length).toBe(before) // not tried again by itself
  // Changed by the engineer: the UUID stays, and the photo that the server has is not sent again.
  await store.reopenReport('r1')
  const draft = await store.openDraft('W1', 'another-uuid', emptyForm, '2026-12-31T06:00:00Z')
  expect(draft.clientReportUuid).toBe('r1')
  expect((await store.listPhotos()).find(({ clientPhotoUuid }) => clientPhotoUuid === 'p-r1')?.reportId).toBeNull()
})
