import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApi } from '../src/logic/api.js'
import { createStore } from '../src/logic/store.js'
import { createSync, retryDelay } from '../src/logic/sync.js'
import { openDatabase, sha256, startServer } from './helpers.js'

const newFile = () => join(mkdtempSync(join(tmpdir(), 'atlas-')), 'phone.db')
const photo = () => new Uint8Array(randomBytes(200000))
function sample(bytes, more = {}) {
  return { id: randomUUID(), photo: bytes, payload: { workId: 'SAMPLE-W', viewpointId: 'SAMPLE-V', recordedAt: '2027-01-02T05:00:00.000Z', photoSha256: bytes && sha256(bytes), ...more } }
}
async function startPhone(file, url) {
  const db = openDatabase(file)
  const store = await createStore(db)
  return { store, sync: createSync({ store, api: createApi({ baseUrl: url, fetch, token: 'sample-token' }) }), kill: () => db.close() }
}

test('ACCEPTANCE: offline, save, restart, reconnect, sync twice: exactly one report', async () => {
  const file = newFile()
  const probe = await startServer()
  const { port, url } = probe
  await probe.stop() // flight mode

  let phone = await startPhone(file, url)
  const report = sample(photo())
  await phone.store.saveReport(report)
  assert.equal((await phone.sync.syncReports()).problem, 'unreachable')
  phone.kill() // the app is closed

  phone = await startPhone(file, url) // and opened again
  const [held] = await phone.store.listReports()
  assert.equal(held.status, 'pending')
  assert.deepEqual(new Uint8Array(await phone.store.getPhoto(report.id)), report.photo)

  const server = await startServer({ port }) // reconnected
  await phone.sync.syncReports({ manual: true })
  await phone.sync.syncReports({ manual: true })
  assert.equal(server.state.reports.size, 1)
  assert.deepEqual(new Uint8Array(server.state.reports.get(report.id).photo), report.photo)
  assert.equal((await phone.store.listReports())[0].status, 'sent')
  phone.kill()
  await server.stop()
})

for (const lost of [1, 2, 3]) {
  test(`${lost} lost replies: the phone keeps its copy, retries the same ID, and one report exists`, async () => {
    const server = await startServer()
    const phone = await startPhone(newFile(), server.url)
    const report = sample(photo())
    await phone.store.saveReport(report)
    server.state.loseReplies = lost // the server saves, but its answer never arrives
    for (let i = 0; i < lost; i += 1) {
      assert.equal((await phone.sync.syncReports()).problem, 'unreachable')
      assert.equal((await phone.store.getPhoto(report.id)).length, report.photo.length)
    }
    assert.equal((await phone.sync.syncReports()).problem, null)
    assert.equal(server.state.reports.size, 1)
    assert.equal((await phone.store.listReports())[0].attempts, lost)
    phone.kill()
    await server.stop()
  })
}

test('two syncs at the same moment share one run', async () => {
  const server = await startServer()
  const phone = await startPhone(newFile(), server.url)
  await phone.store.saveReport(sample(photo()))
  await Promise.all([phone.sync.syncReports(), phone.sync.syncReports({ manual: true })])
  assert.equal(server.state.requests.length, 2) // one for the answers, one for the photo
  phone.kill()
  await server.stop()
})

test('saving the same ID twice keeps one report', async () => {
  const phone = await startPhone(newFile(), 'http://127.0.0.1:1')
  const report = sample(photo())
  await phone.store.saveReport(report)
  await phone.store.saveReport(report)
  assert.equal((await phone.store.listReports()).length, 1)
  phone.kill()
})

test('a reply naming another photo is not accepted as confirmation', async () => {
  const server = await startServer()
  const phone = await startPhone(newFile(), server.url)
  const report = sample(photo())
  await phone.store.saveReport(report)
  server.state.answer = () => [200, { reportId: report.id, photoSha256: 'wrong' }]
  assert.equal((await phone.sync.syncReports()).problem, 'bad-response')
  assert.equal((await phone.store.listReports())[0].status, 'pending')
  assert.ok(await phone.store.getPhoto(report.id))
  phone.kill()
  await server.stop()
})

test('a rejected report keeps its photo and does not hold back the next one', async () => {
  const server = await startServer()
  const phone = await startPhone(newFile(), server.url)
  const bad = sample(photo())
  const good = sample(photo(), { recordedAt: '2027-01-02T06:00:00.000Z' })
  await phone.store.saveReport(bad)
  await phone.store.saveReport(good)
  server.state.answer = (request) => request.url.includes(bad.id) && [422, {}]
  assert.equal((await phone.sync.syncReports()).sent, 1)
  const status = Object.fromEntries((await phone.store.listReports()).map((row) => [row.id, row.status]))
  assert.deepEqual(status, { [bad.id]: 'blocked', [good.id]: 'sent' })
  assert.ok(await phone.store.getPhoto(bad.id))
  server.state.answer = null
  assert.equal((await phone.sync.syncReports()).sent, 0) // automatic sync leaves it alone
  assert.equal((await phone.sync.syncReports({ manual: true })).sent, 1)
  phone.kill()
  await server.stop()
})

test('an ended session keeps everything and stops', async () => {
  const server = await startServer()
  const phone = await startPhone(newFile(), server.url)
  await phone.store.saveReport(sample(photo()))
  server.state.answer = () => [401, {}]
  assert.equal((await phone.sync.syncReports()).problem, 'signed-out')
  assert.equal((await phone.store.listReports())[0].status, 'pending')
  phone.kill()
  await server.stop()
})

test('works and earlier photos are kept for offline use, and the token never goes to file storage', async () => {
  const file = newFile()
  const server = await startServer()
  const root = server.url.replace('/api', '')
  const work = (id) => ({ works: [{ stableId: 'W', viewpoints: [{ viewpointId: 'V', lastPhoto: { photoId: id, url: `${root}/file/${id}` } }] }] })
  let phone = await startPhone(file, server.url)
  server.state.works = work('P1')
  await phone.sync.downloadWorks()
  server.state.works = work('P2')
  assert.deepEqual(await phone.sync.downloadWorks(), { missing: 0 })
  const fileRequest = server.state.requests.find(({ url }) => url.startsWith('/file/'))
  assert.equal(fileRequest.headers.authorization, undefined)
  await server.stop()
  phone.kill()
  phone = await startPhone(file, server.url)
  assert.equal((await phone.store.getWorks()).works[0].stableId, 'W')
  assert.equal(await phone.store.getOverlay('P2'), Buffer.from([1, 2, 3, 4]).toString('base64'))
  assert.equal(await phone.store.getOverlay('P1'), null)
  phone.kill()
})

test('retries slow down but never stop', () => {
  assert.deepEqual([1, 2, 3, 20].map(retryDelay), [30000, 60000, 120000, 900000])
})
