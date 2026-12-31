import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { openStore } from '../storage/database'
import { has, newPhone, open, press, restart, settle, signIn, stop } from '../test/app'
import { phone } from '../test/phone'
import { makeWork } from '../test/server'

let server: ReturnType<typeof newPhone>
beforeEach(() => {
  server = newPhone()
  phone.location.spot = { latitude: 0.11, longitude: 0.1 } // at the building of SAMPLE W1
  server.rounds.u1 = [makeWork('W1', { viewpoints: [{ id: 'v1', name: 'Front', lastPhoto: { id: 'p1', takenAt: '2026-12-20T06:00:00Z' } }, { id: 'v2', name: 'Back', lastPhoto: null }] })]
})
afterEach(async () => { await stop(); phone.remove() })

async function toPhotos(button = 'Start the weekly report') {
  await fireEvent.press(await screen.findByText('SAMPLE W1'))
  await settle()
  await press(button)
}
async function toCamera(name = 'Front') {
  await open()
  await signIn()
  await toPhotos()
  await press(`Take: ${name}`)
}
const shoot = async () => { await press('Take the photo'); await settle() }
async function saved() { const store = await openStore('u1'); const list = await store.listPhotos(); const files = await Promise.all(list.map(({ clientPhotoUuid }) => store.getPhotoFile(clientPhotoUuid))); await store.close(); return { list, files } }

test('a photo taken in flight mode is there after a restart, with the same hash and all its facts', async () => {
  await open()
  await signIn()
  await act(async () => { phone.setOnline(false) })
  await toPhotos()
  expect(has('0 of 2 viewpoints done')).toBe(true)
  await press('Next photo: Front')
  const before = Date.now()
  await shoot()
  expect(has(/You are at the work: 0 m away, accurate to 6 m/)).toBe(true)
  await press('Save the photo')
  expect(has('1 of 2 viewpoints done')).toBe(true)
  await restart()
  await toPhotos('Go on with the draft')
  expect(has('1 of 2 viewpoints done')).toBe(true)
  await press('See the photo: Front')
  await waitFor(() => expect(has('Checked now: the photo is unchanged since it was taken.')).toBe(true))
  await stop()
  const { list: [record], files: [file] } = await saved()
  expect(record?.sha256).toBe(createHash('sha256').update(Buffer.from([0xff, 0xd8, 0xff, 1])).digest('hex'))
  expect(Array.from(file ?? [])).toEqual([0xff, 0xd8, 0xff, 1])
  expect(record).toMatchObject({ workId: 'W1', viewpointId: 'v1', userId: 'u1', needsReview: false, reviewReason: null, appVersion: '0.1.0 (1)', compass: { magneticDegrees: 90, trueDegrees: null, calibration: 2 }, location: { latitude: 0.11, longitude: 0.1, accuracyMetres: 6, isMock: false } })
  expect(record?.clientPhotoUuid).toMatch(/^[0-9a-f-]{36}$/)
  expect(record?.timeZone).toBeTruthy()
  expect(Date.parse(record?.takenAt ?? '')).toBeGreaterThanOrEqual(before)
  expect(Date.parse(record?.location?.fixedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(record?.takenAt ?? '')) // made after the photo, not a saved one
})

test('the last photo of the same viewpoint lies faintly over the camera, and can be changed and hidden', async () => {
  await toCamera()
  expect(screen.getByLabelText('Last photo: 20 Dec 2026')).toHaveStyle({ opacity: 0.35 })
  await fireEvent(screen.getByLabelText('How strongly the last photo shows'), 'valueChange', 0.6)
  expect(screen.getByLabelText('Last photo: 20 Dec 2026')).toHaveStyle({ opacity: 0.6 })
  await press('Hide last photo')
  expect(screen.queryByLabelText('Last photo: 20 Dec 2026')).toBeNull()
  await press('Back')
  await press('Take: Back')
  expect(has('First photo. This will be the baseline.')).toBe(true)
})

test('camera: the reason comes before the question, and a refusal says where to go', async () => {
  phone.camera.permission = 'not-determined'
  phone.camera.answer = false
  await toCamera()
  expect(has(/can only be taken with the camera in this app/)).toBe(true)
  await press('Allow the camera')
  expect(has(/Open the settings, tap Permissions, then Camera/)).toBe(true)
  expect(screen.getByRole('button', { name: 'Open the settings' })).toBeTruthy()
  expect(screen.queryByTestId('live-camera')).toBeNull()
})

test.each([['denied', /Location is blocked for this app/, 'Allow location'], ['off', /Location is switched off on this phone/, 'Open the location settings']] as const)('location %s: it says what to do, and the photo goes for review without a place', async (kind, text, button) => {
  if (kind === 'denied') phone.location.granted = false
  else phone.location.isOn = false
  await toCamera()
  expect(has(text)).toBe(true)
  expect(screen.getByRole('button', { name: button })).toBeTruthy()
  await shoot()
  expect(has(/Location not available\./)).toBe(true)
  await press('Send for review')
  expect(has('Marked for review, because of the location')).toBe(true)
  await stop()
  expect((await saved()).list[0]).toMatchObject({ location: null, needsReview: true, check: { result: 'noFix', distanceMetres: null } })
})

test('too far away: a reason is needed, and the true place is kept', async () => {
  phone.location.spot = { latitude: 0.12, longitude: 0.1 }
  await toCamera()
  await shoot()
  expect(has(/This location is 1\.1 km from the work\. The limit is 100 m/)).toBe(true)
  expect(screen.getByRole('button', { name: 'Send for review' })).toBeDisabled()
  await fireEvent.changeText(screen.getByLabelText('Why send it like this?'), 'SAMPLE reason')
  await press('Send for review')
  await stop()
  expect((await saved()).list[0]).toMatchObject({ location: { latitude: 0.12, longitude: 0.1 }, needsReview: true, reviewReason: 'SAMPLE reason', check: { result: 'far', limitMetres: 100 } })
})
test('a mock location is said and kept', async () => {
  phone.gps.isMock = true
  await toCamera()
  await shoot()
  expect(has(/Android reports a mock location/)).toBe(true)
  await fireEvent.changeText(screen.getByLabelText('Why send it like this?'), 'SAMPLE')
  await press('Send for review')
  await stop()
  expect((await saved()).list[0]).toMatchObject({ location: { isMock: true }, check: { result: 'mock' } })
})
test('weak location: live accuracy and a retry before the photo, review after it', async () => {
  phone.gps.accuracy = 45
  await toCamera()
  expect(has(/Location is weak: accurate only to 45 m/)).toBe(true)
  expect(screen.getByRole('button', { name: 'Try location again' })).toBeTruthy()
  phone.gps.accuracy = 8
  await settle()
  expect(has('Location is accurate to 8 m')).toBe(true)
})
test('without limits from /config nothing is guessed', async () => {
  server.config = null
  await toCamera()
  await shoot()
  expect(has(/The allowed distance is not saved on this phone, so it was not checked/)).toBe(true)
  expect(screen.getByRole('button', { name: 'Send for review' })).toBeTruthy()
})
test('an old saved location is not used', async () => {
  phone.gps.isStale = true
  await toCamera()
  await shoot()
  expect(has(/Stand still while the phone gets a new location/)).toBe(true)
  expect(screen.getByRole('button', { name: 'Save the photo' })).toBeDisabled()
  phone.gps.isStale = false
  await settle()
  expect(has(/You are at the work/)).toBe(true)
})

test('a blurred, dark photo asks for a new one, but can be kept', async () => {
  phone.camera.detail = 1
  phone.camera.level = 20
  await toCamera()
  await shoot()
  expect(has(/looks blurred/) && has(/looks too dark/)).toBe(true)
  phone.camera.detail = 60
  phone.camera.level = 128
  await press('Take it again')
  await shoot()
  expect(has(/looks/)).toBe(false)
  await press('Save the photo')
  await stop()
  expect((await saved()).list).toHaveLength(1)
})
test('the exact same file is refused, for any viewpoint', async () => {
  await toCamera()
  await shoot()
  await press('Save the photo')
  phone.camera.isRepeat = true
  await press('Next photo: Back')
  await shoot()
  await press('Save the photo')
  expect(has('This exact photo is already saved. Take a new one.')).toBe(true)
  await stop()
  expect((await saved()).list).toHaveLength(1)
})
test('logout warns about photos, and only the same person gets them back', async () => {
  await toCamera()
  await shoot()
  await press('Save the photo')
  await restart()
  await press('Log out')
  expect(has(/1 photo is only on this phone\. They stay locked/)).toBe(true)
  await press('Log out')
  await signIn('sita')
  await press('Log out')
  expect(has(/only on this phone/)).toBe(false)
  await press('Log out')
  await signIn('ravi')
  await toPhotos('Go on with the draft')
  expect(has('1 of 2 viewpoints done')).toBe(true)
})

test('there is no gallery, file picker or share route in the code, and no screenshot of the preview', () => {
  const root = join(__dirname, '..', '..')
  const code = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? code(join(folder, entry.name)) : /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [join(folder, entry.name)] : []))
  const forbidden = /image-?picker|document-?picker|launchImageLibrary|media-?library|camera-?roll|share-?intent|receive-?sharing|content:\/\/|takeSnapshot|renderInto/i
  expect([...code(join(root, 'src')), join(root, 'package.json')].filter((file) => forbidden.test(readFileSync(file, 'utf8')))).toEqual([])
})
