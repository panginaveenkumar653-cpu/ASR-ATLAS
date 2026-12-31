import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { openStore } from '../storage/database'
import { has, newPhone, open, press, restart, settle, signIn, stop } from '../test/app'
import { phone } from '../test/phone'
import { makeWork } from '../test/server'
import { emptyForm } from './form'

const LAST = { reportId: 'old', reportedAt: '2026-12-20T06:00:00Z', stage: 'Base', progressPercent: 60, expenditure: '1250000.50', workDone: 'SAMPLE last work', bottleneck: 'None', nextAction: 'SAMPLE last action', quantities: [{ item: 'Concrete', done: 40, planned: 100, unit: 'm3' }] }
let server: ReturnType<typeof newPhone>
beforeEach(() => {
  server = newPhone()
  phone.location.spot = { latitude: 0.11, longitude: 0.1 }
  server.rounds.u1 = [makeWork('W1', { lastAccepted: LAST, quantityItems: [{ item: 'Concrete', planned: 100, unit: 'm3' }], viewpoints: [{ id: 'v1', name: 'Front', lastPhoto: null }] })]
})
afterEach(async () => { await stop(); phone.remove() })

const offline = (isOffline = true) => act(async () => { phone.setOnline(!isOffline) })
const type = async (label: string, text: string) => { await fireEvent.changeText(screen.getByLabelText(label), text); await settle() }
const pick = async (role: 'radio' | 'checkbox', name: string) => { await fireEvent.press(screen.getByRole(role, { name })); await settle() }
async function toReport(button = 'Start the weekly report') {
  await fireEvent.press((await screen.findAllByText('SAMPLE W1'))[0] as never)
  await settle()
  await press(button)
}
async function photo() {
  await press('Next photo: Front')
  await press('Take the photo')
  await settle()
  await press('Save the photo')
}
async function details(progress = '65') {
  await press('Next: details')
  await type('Stage', 'SAMPLE stage')
  await type('Progress in %', progress)
  await type('Concrete (m3)', '45.5')
  await type('Work done this week', 'SAMPLE done')
  await press('Nothing is holding it up')
  await type('Next action', 'SAMPLE next')
  await press('In 7 days')
}
async function fill(progress?: string) {
  await photo()
  await press('Go on to the status')
  await pick('radio', 'In progress')
  await details(progress)
  await press('Next: check')
}
async function read<T>(job: (store: Awaited<ReturnType<typeof openStore>>) => Promise<T>) { const store = await openStore('u1'); try { return await job(store) } finally { await store.close() } }

test('flight mode, photo, save, force close, reopen: the report is there, and goes out once when the signal returns', async () => {
  await open()
  await signIn()
  await offline()
  await toReport()
  await fill()
  await fireEvent.press(screen.getByRole('button', { name: 'Save the report' }))
  await settle()
  expect(has('Saved on this phone')).toBe(true)
  await restart()
  expect(has('1 report waiting')).toBe(true)
  expect(has('Pending sync')).toBe(true)
  await press('My reports: 1 waiting')
  expect(has('No connection to the server. Try again when there is a signal.')).toBe(true)
  await offline(false)
  await waitFor(() => expect(has('Reported, awaiting review')).toBe(true))
  expect(has('No reports waiting')).toBe(true)
  expect(server.reports.size).toBe(1)
  expect(server.asked.filter(({ path }) => path === '/field/reports')).toHaveLength(1)
  const [uuid, { body }] = [...server.reports][0] ?? ['', { body: {} as Record<string, unknown> }]
  expect(body).toMatchObject({ clientReportUuid: uuid, workId: 'W1', correctsReportId: null, status: 'In progress', stage: 'SAMPLE stage', progressPercent: 65, expenditure: null, quantities: [{ item: 'Concrete', done: 45.5, planned: 100, unit: 'm3' }], workDone: 'SAMPLE done', bottleneck: 'None', nothingChanged: false })
  expect(body.clientPhotoUuids).toEqual([...server.photos.keys()])
})

test('two quick taps on Sync now make one report', async () => {
  server.onSend = () => new Response('{}', { status: 500 })
  await open()
  await signIn()
  await toReport()
  await fill()
  await press('Save the report')
  await press('My reports')
  const button = await screen.findByRole('button', { name: 'Sync now' })
  server.asked.length = 0
  server.onSend = async () => { await new Promise((done) => setTimeout(done, 50)); return null }
  await act(async () => { void fireEvent.press(button); void fireEvent.press(button) })
  await waitFor(() => expect(has('Reported, awaiting review')).toBe(true))
  expect(server.asked.filter(({ path }) => path === '/field/reports')).toHaveLength(1)
  expect(server.asked.filter(({ path }) => path === '/field/photos')).toHaveLength(1)
  expect(server.reports.size).toBe(1)
})

test('last week is shown, never filled in; a draft with the same UUID survives every closing', async () => {
  await open()
  await signIn()
  await toReport()
  await stop()
  const uuid = (await read((store) => store.openDraft('W1', 'other-1', emptyForm, ''))).clientReportUuid
  expect(uuid).toMatch(/^[0-9a-f-]{36}$/)
  await open()
  expect(has('Draft')).toBe(true)
  await toReport('Go on with the draft')
  await press('Go on to the status')
  await press('Next: details')
  expect(has('Last accepted: 60%')).toBe(true)
  expect(has('Planned: 100. Last accepted: 40')).toBe(true)
  expect(has(/Last accepted: ₹ 12,50,000\.50/)).toBe(true)
  for (const label of ['Stage', 'Progress in %', 'Concrete (m3)', 'Work done this week', 'Next action']) expect(screen.getByLabelText(label).props.value).toBe('')
  await type('Work done this week', 'SAMPLE half a sente')
  await restart()
  await toReport('Go on with the draft')
  expect(screen.getByLabelText('Work done this week').props.value).toBe('SAMPLE half a sente') // the same step, the same text
  await stop()
  expect((await read((store) => store.openDraft('W1', 'other-2', emptyForm, ''))).clientReportUuid).toBe(uuid)
})

test('rules: photo, halted, lower progress, 100%, and no "Handed over"', async () => {
  await open()
  await signIn()
  await toReport()
  await press('Go on to the status')
  expect(screen.queryByRole('radio', { name: 'Handed over' })).toBeNull()
  await pick('radio', 'Halted')
  await details('55')
  expect(has('This is lower than the last accepted value.')).toBe(true)
  await press('Next: check')
  for (const text of ['Take at least one photo', 'Say why the work is halted', 'Say who must act', 'Explain why the progress is lower']) expect(has(`• ${text}`)).toBe(true)
  expect(screen.getByRole('button', { name: 'Save the report' })).toBeDisabled()
  await press('Go to 3 of 4: Details')
  await type('Progress in %', '100')
  expect(has('Handover stays pending until transfer is documented.')).toBe(true)
  await type('Progress in %', '101')
  expect(has('Give the progress as a number from 0 to 100')).toBe(true)
})

test('"Nothing changed" needs a reason and still a new photo, and sends no old values', async () => {
  await open()
  await signIn()
  await toReport()
  await press('Go on to the status')
  await pick('radio', 'In progress')
  await pick('checkbox', 'Nothing changed since the last report')
  await press('Next: details')
  await type('Next action', 'SAMPLE next')
  await press('Tomorrow')
  await press('Next: check')
  expect(has('• Say why nothing changed')).toBe(true)
  await press('Go to 1 of 4: Photos')
  await photo()
  await press('Go on to the status')
  await type('Why did nothing change?', 'SAMPLE rain')
  await press('Next: details')
  await press('Next: check')
  await press('Save the report')
  await waitFor(() => expect(server.reports.size).toBe(1))
  expect([...server.reports.values()][0]?.body).toMatchObject({ nothingChanged: true, nothingChangedReason: 'SAMPLE rain', progressPercent: null, workDone: null, quantities: [] })
})

test('full storage: it does not say "Saved", the draft stays, and it works after space is made', async () => {
  await open()
  await signIn()
  await toReport()
  await fill()
  await press('Back')
  await type('Work done this week', 'SAMPLE '.repeat(4000)) // larger than the space that is left inside the file
  await press('Next: check')
  phone.fillStorage()
  await press('Save the report')
  expect(has(/The report is not saved yet\. The storage of this phone is full\. Your draft is kept/)).toBe(true)
  expect(has('Saved on this phone')).toBe(false)
  expect(server.reports.size).toBe(0)
  phone.freeStorage()
  await press('Save the report')
  expect(has('Saved on this phone')).toBe(true)
  await waitFor(() => expect(server.reports.size).toBe(1))
}, 20_000)

test('a returned report: the correction is a new report that names it, and the returned one stays', async () => {
  await open()
  await signIn()
  await toReport()
  await fill()
  await press('Save the report')
  await waitFor(() => expect(server.reports.size).toBe(1))
  const [first] = [...server.reports.keys()]
  server.rounds.u1 = [makeWork('W1', { returned: { reportId: 'report-1', reason: 'SAMPLE wrong side', deadline: '2027-01-04', returnedBy: 'SAMPLE AE' }, viewpoints: [{ id: 'v1', name: 'Front', lastPhoto: null }] })]
  await press('Back to my round')
  await press('Update my round')
  await toReport('Correct the returned report')
  expect(has(/This corrects a returned report\. Reason: SAMPLE wrong side/)).toBe(true)
  expect(has('0 of 1 viewpoints done')).toBe(true) // the photos of the returned report stay with it
  await photo()
  await press('Go on to the status')
  await pick('radio', 'In progress')
  await pick('checkbox', 'Nothing changed since the last report')
  await type('Why did nothing change?', 'SAMPLE')
  await press('Next: details')
  await type('Next action', 'SAMPLE next')
  await press('Tomorrow')
  await press('Next: check')
  await press('Save the report')
  await waitFor(() => expect(server.reports.size).toBe(2))
  const second = [...server.reports.values()][1]?.body
  expect(second?.correctsReportId).toBe('report-1')
  expect(second?.clientReportUuid).not.toBe(first)
  await press('My reports')
  expect(has('Returned')).toBe(true)
  expect(has('Reported, awaiting review')).toBe(true)
  expect(has('Corrects a returned report')).toBe(true)
})

test('refused by the server: the reason is shown, and the engineer can change it and save again', async () => {
  let isRefused = true
  server.onSend = (path) => (path === '/field/reports' && isRefused ? new Response(JSON.stringify({ message: 'SAMPLE reason' }), { status: 422 }) : null)
  await open()
  await signIn()
  await toReport()
  await fill()
  await press('Save the report')
  await press('My reports')
  await waitFor(() => expect(has('Failed')).toBe(true))
  expect(has('The server answered: SAMPLE reason')).toBe(true)
  expect(has('1 report waiting')).toBe(true)
  isRefused = false
  await press('Change it and save again')
  await press('Save the report')
  await waitFor(() => expect(server.reports.size).toBe(1))
  expect(server.photos.size).toBe(1)
})
