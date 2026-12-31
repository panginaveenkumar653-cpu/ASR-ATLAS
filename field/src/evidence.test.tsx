import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { chooseStrings } from './strings'
import { has, newPhone, open, press, restart, settle, signIn, stop } from './test/app'
import { phone } from './test/phone'
import { makeWork } from './test/server'

const SIDES = [['v1', 'Front', 'front'], ['v2', 'Left', 'left'], ['v3', 'Back', 'back']].map(([id, name, side]) => ({ id, name, side, lastPhoto: null }))
let server: ReturnType<typeof newPhone>
beforeEach(() => {
  server = newPhone()
  phone.location.spot = { latitude: 0.11, longitude: 0.1 }
  server.rounds.u1 = [makeWork('W1', { plan: 'building', viewpoints: SIDES })]
})
afterEach(async () => { await stop(); phone.remove(); chooseStrings('en') })
const offline = (isOffline = true) => act(async () => { phone.setOnline(!isOffline) })
const type = async (label: string, text: string) => { await fireEvent.changeText(screen.getByLabelText(label), text); await settle() }
const button = (name: string) => screen.queryByRole('button', { name })
async function toReport(name = 'Start the weekly report') { await fireEvent.press((await screen.findAllByText('SAMPLE W1'))[0] as never); await settle(); await press(name) }
async function toDetails(name?: string) { await toReport(name); await press('Go on to the status'); await press('Next: details') }

test('PLAN: shows done, left and returned, starts with the returned side, and a tap opens that camera', async () => {
  server.rounds.u1 = [makeWork('W1', { plan: 'building', viewpoints: SIDES, returned: { reportId: 'old', reason: 'SAMPLE', deadline: null, returnedBy: null, viewpointIds: ['v2'] } })]
  await open()
  await signIn()
  await toReport('Correct the returned report')
  expect(has('Plan of the building')).toBe(true)
  for (const name of ['1. Front: Left', '2. Left: Returned, take it again', '3. Back: Left', 'Next photo: Left']) expect(button(name)).toBeTruthy()
  await press('2. Left: Returned, take it again')
  await press('Take the photo')
  await settle()
  await press('Save the photo')
  expect(button('2. Left: Done')).toBeTruthy()
  expect(button('Next photo: Front')).toBeTruthy()
})
test('PLAN: what the server does not say is said, not guessed from the name', async () => {
  server.rounds.u1 = [makeWork('W1', { plan: 'tank', viewpoints: [SIDES[0], { ...SIDES[1], side: null }], returned: { reportId: 'old', reason: 'SAMPLE', deadline: null, returnedBy: null } }), makeWork('W2')]
  await open()
  await signIn()
  await toReport('Correct the returned report')
  expect(has('Not placed on the plan: 2. See the list below.')).toBe(true)
  expect(has('The server does not say which sides were returned. Read the reason above.')).toBe(true)
  expect(button('2. Left: Left')).toBeNull()
  await press('Back')
  await press('Back')
  await fireEvent.press(screen.getByText('SAMPLE W2'))
  await settle()
  await press('Start the weekly report')
  expect(has('No plan is recorded for this work. Use the list below.')).toBe(true)
})

test('LANGUAGE: switched without a signal, kept after a restart, no English left, marked as needing review', async () => {
  await open()
  await signIn()
  await offline()
  await press('తెలుగు')
  const seen: string[] = []
  const look = () => {
    const walk = (node: unknown): void => {
      if (typeof node === 'string') { seen.push(node); return }
      if (Array.isArray(node)) { node.forEach(walk); return }
      const { props = {}, children = [] } = (node ?? {}) as { props?: Record<string, unknown>; children?: unknown }
      if (typeof props.accessibilityLabel === 'string') seen.push(props.accessibilityLabel)
      walk(children ?? [])
    }
    walk(screen.toJSON())
  }
  look()
  expect(has(/needs review/)).toBe(true)
  await restart()
  expect(has('నా పర్యటన')).toBe(true)
  await fireEvent.press((await screen.findAllByText('SAMPLE W1'))[0] as never); await settle(); look()
  await press('వారపు నివేదిక ప్రారంభించండి'); look()
  await press('తర్వాతి ఫోటో: Front'); look()
  await press('ఫోటో తీయండి'); await settle(); look()
  await press('ఫోటోను భద్రపరచండి'); look()
  await press('స్థితికి వెళ్లండి'); look()
  await press('తర్వాత: వివరాలు'); look()
  await press('తర్వాత: సరిచూడండి'); look()
  const allowed = /SAMPLE( village| mandal)?|Front|Left|Back|School|Under progress|needs review|English|W\d/g
  expect([...new Set(seen)].filter((text) => /[A-Za-z]{2,}/.test(text.replace(allowed, '')))).toEqual([])
  expect(seen.length).toBeGreaterThan(100)
})

test('VOICE: recorded without a signal, sent later, corrected, and only the confirmed text joins the report', async () => {
  await open()
  await signIn()
  await offline()
  await toDetails()
  await type('Work done this week', 'SAMPLE typed')
  await press('Speak in Telugu: Work done this week')
  await press('Stop and save')
  expect(has('Saved on this phone, waiting to be sent')).toBe(true)
  expect(phone.voice.openFile).toBe(false) // the recorder's own file is gone
  expect(server.notes.size).toBe(0)
  await restart()
  await offline(false)
  await waitFor(() => expect(has('Voice text ready')).toBe(true))
  expect([...server.notes.values()][0]).toMatchObject({ record: { workId: 'W1', field: 'workDone', language: 'te-IN', mimeType: 'audio/mp4' }, bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]) })
  await toReport('Go on with the draft')
  expect(screen.getByLabelText('Work done this week').props.value).toBe('SAMPLE typed') // nothing joins by itself
  await press('Next: check')
  expect(has('1 voice note is not in this report. Only text that you confirm goes in.')).toBe(true)
  await press('Back')
  await type('Text of the voice note', 'SAMPLE corrected')
  await press('The text is right. Add it to the report')
  expect(screen.getByLabelText('Work done this week').props.value).toBe('SAMPLE typed\nSAMPLE corrected')
  expect(screen.queryByLabelText('Text of the voice note')).toBeNull()
  await restart()
  await toReport('Go on with the draft')
  expect(screen.getByLabelText('Work done this week').props.value).toBe('SAMPLE typed\nSAMPLE corrected')
})
test('VOICE: a lost answer makes one note; without a speech service it waits and typing goes on; refused is said', async () => {
  let isLost = true
  server.onSend = (path) => { if (path !== '/field/voice-notes' || !isLost) return null; isLost = false; return 'lost' }
  server.speech = { state: 'pending' }
  await open()
  await signIn()
  await toDetails()
  await press('Speak in Telugu: Next action')
  await press('Stop and save')
  await offline(); await offline(false)
  await waitFor(() => expect(has('Sent. The text is not ready yet')).toBe(true))
  expect(server.notes.size).toBe(1)
  server.speech = null
  await press('Speak in Telugu: What is holding it up?')
  await press('Stop and save')
  await waitFor(() => expect(has(/The server cannot turn speech into text yet/)).toBe(true))
  await type('Next action', 'SAMPLE typed')
  expect(screen.getByLabelText('Next action').props.value).toBe('SAMPLE typed')
  server.speech = { state: 'ready', text: 'x' }
  server.onSend = (path) => (path === '/field/voice-notes' ? new Response(JSON.stringify({ message: 'SAMPLE too noisy' }), { status: 422 }) : null)
  await offline(); await offline(false)
  await waitFor(() => expect(has('No text could be made')).toBe(true))
  expect(has('The server answered: SAMPLE too noisy')).toBe(true)
})
test('VOICE: without the microphone it says so, and leaving the screen saves what was said', async () => {
  phone.voice.isAllowed = false
  await open()
  await signIn()
  await offline()
  await toDetails()
  await press('Speak in Telugu: Next action')
  expect(has(/The microphone is blocked for this app/)).toBe(true)
  phone.voice.isAllowed = true
  await press('Speak in Telugu: Next action')
  await press('Next: check')
  expect(has(/1 voice note is not in this report/)).toBe(true)
})
