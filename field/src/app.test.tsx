// The whole app on a pretend phone: real screens, real SQLite files, invented server.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { openStore } from './storage/database'
import { phone } from './test/phone'
import { has, newPhone, open, press, restart, settle, signIn, stop } from './test/app'
import { saveSample } from './test/report'
import { makeWork } from './test/server'

let server: ReturnType<typeof newPhone>
beforeEach(() => { server = newPhone() })
afterEach(async () => { await stop(); phone.remove() })
async function saveReport(userId: string, id = 'rep1') {
  const store = await openStore(userId)
  await saveSample(store, id)
  await store.close()
}
const reportsOf = async (userId: string) => { const store = await openStore(userId); const list = await store.listReports(); await store.close(); return list }

test('after one update, flight mode and a restart, My round still opens, with location and photos', async () => {
  await open()
  await signIn()
  await waitFor(() => expect(has('SAMPLE W1')).toBe(true))
  expect(has(/^Saved for offline at \d+ \w+ \d{4}, \d+:\d\d [ap]m$/)).toBe(true)
  await act(async () => { phone.setOnline(false) })
  server.asked.length = 0
  await restart()
  expect(has('SAMPLE W1')).toBe(true)
  expect(has('○ No signal')).toBe(true)
  await fireEvent.press(screen.getByText('SAMPLE W1'))
  await settle()
  expect(has('The location of this work is saved on this phone.')).toBe(true)
  expect(screen.getByLabelText('Last photo from Front').props.source.uri).toBe('data:image/jpeg;base64,/9j/Bw==')
  expect(server.asked).toEqual([])
})

test('a typed link opens an assigned work, but never one of another area, and does not ask the server for it', async () => {
  await open()
  await signIn()
  phone.link = 'atlasfield://works/W2'
  await restart()
  expect(has('Photo viewpoints')).toBe(true)
  phone.link = 'atlasfield://works/W9' // assigned to someone else
  await restart()
  expect(has('This work is not in your round')).toBe(true)
  expect(has(/SAMPLE W9/)).toBe(false)
  expect(server.asked.some(({ path }) => path.includes('W9'))).toBe(false)
})

test('a work that is no longer assigned leaves the phone at the next update', async () => {
  await open()
  await signIn()
  server.rounds.u1 = [makeWork('W2')]
  await press('Update my round')
  await waitFor(() => expect(has('SAMPLE W1')).toBe(false))
  expect(has('SAMPLE W2')).toBe(true)
})

test('an unsent report survives a restart, the end of the sign-in, and logout; only the same person sees it', async () => {
  await open()
  await signIn()
  await stop()
  await saveReport('u1')
  server.endSessions() // the server no longer accepts any token
  await open()
  expect(has('1 report waiting')).toBe(true)
  await waitFor(() => expect(has('Sign in again before you can send or update. You can go on working.')).toBe(true))
  expect(has('SAMPLE W1')).toBe(true) // work goes on
  expect(has('Pending sync')).toBe(true)
  expect(phone.secrets.has('tokens')).toBe(false)
  await restart()
  expect(has('1 report waiting')).toBe(true)

  await press('Log out')
  expect(has(/1 report is not sent yet\. They stay locked on this phone/)).toBe(true)
  await press('Log out')
  expect(has('Sign in')).toBe(true)
  expect(has(/waiting/)).toBe(false)
  expect(phone.secrets.has('user')).toBe(false)

  await signIn('sita')
  await waitFor(() => expect(has('SAMPLE W9')).toBe(true))
  expect(has('No reports waiting')).toBe(true)
  expect(has('SAMPLE W1')).toBe(false)
  expect(server.reports.size).toBe(0) // the other person does not send it
  await press('Log out'); await press('Log out')
  await signIn('ravi')
  await waitFor(() => expect(server.reports.get('rep1')).toMatchObject({ userId: 'u1' })) // sent by its owner, at once
  await stop()
  expect(await reportsOf('u1')).toMatchObject([{ id: 'rep1', workId: 'W1', payload: { workDone: 'SAMPLE work' }, state: 'sent' }])
})

test('signing in again keeps the work and updates; another person cannot take over', async () => {
  await open()
  await signIn()
  server.endSessions()
  await press('Update my round')
  await press('Sign in again')
  await signIn('sita')
  expect(has(/This phone is open for SAMPLE one/)).toBe(true)
  expect(JSON.parse(phone.secrets.get('user') ?? '{}')).toMatchObject({ id: 'u1' })
  await signIn('ravi')
  await waitFor(() => expect(has('Update my round')).toBe(true))
  expect(has(/Sign in again before/)).toBe(false)
  expect(phone.secrets.has('tokens')).toBe(true)
})

test('a server that is down, or no signal, does not end the sign-in', async () => {
  await open()
  await signIn()
  const before = phone.secrets.get('tokens')
  server.expireAccess()
  server.isRefreshDown = true
  await press('Update my round')
  expect(has(/Not updated\. What is saved below still works\./)).toBe(true)
  expect(has('SAMPLE W1')).toBe(true)
  expect(phone.secrets.get('tokens')).toBe(before)
})

test('without location the list is in order of due date and says so', async () => {
  phone.location.isOn = false
  server.rounds.u1 = [makeWork('W1', { dueDate: '2099-03-01' }), makeWork('W2', { dueDate: '2099-02-01' })]
  await open()
  await signIn()
  await waitFor(() => expect(has(/Location is off, so the list is in order of due date\./)).toBe(true))
  expect(screen.getAllByText(/^SAMPLE W\d$/).map((node) => node.props.children)).toEqual(['SAMPLE W2', 'SAMPLE W1'])
  expect(has(/Distance, straight line/)).toBe(false)
})

test('a returned report shows its reason and deadline at the top of the work', async () => {
  server.rounds.u1 = [makeWork('W1', { returned: { reportId: 'r', reason: 'SAMPLE back photo missing', deadline: '2027-01-04', returnedBy: 'SAMPLE AE' } })]
  await open()
  await signIn()
  await waitFor(() => expect(has('Returned')).toBe(true))
  await fireEvent.press(screen.getByText('SAMPLE W1'))
  await settle()
  expect(has('This report was returned')).toBe(true)
  expect(has(/SAMPLE back photo missing/)).toBe(true)
  expect(has(/4 Jan 2027/)).toBe(true)
})

test('a build without encryption stores nothing', async () => {
  phone.hasEncryption = false
  await open()
  await signIn()
  expect(has(/cannot encrypt its data/)).toBe(true)
  expect(phone.secrets.has('tokens')).toBe(false)
})

test('a wrong password is said plainly, and the password box is emptied', async () => {
  await open()
  await signIn('ravi', 'wrong')
  expect(has('The username or password is not correct.')).toBe(true)
  expect(screen.getByLabelText('Password').props.value).toBe('')
})
