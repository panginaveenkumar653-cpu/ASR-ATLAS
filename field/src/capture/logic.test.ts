import { openStore } from '../storage/database'
import { samplePayload } from '../test/report'
import { phone } from '../test/phone'
import { createFreshFix } from './freshFix'
import { checkLocation, type Fix } from './model'
import { measure } from './quality'

const limits = { buildingMetres: 100, roadMetres: 50, weakAccuracyMetres: 30 }
const fix = (latitude: number, accuracyMetres: number | null = 5, longitude = 0): Fix => ({ latitude, longitude, accuracyMetres, fixedAt: '2026-12-31T06:00:00.000Z', isMock: false })
const building = { type: 'Point' as const, coordinates: [0, 0] as [number, number] }
/** 0.001 degrees are about 111 m. */
const road = { type: 'LineString' as const, coordinates: [[-0.05, 0], [0.05, 0]] as [number, number][] }

test('building: the distance to the point, with the accuracy taken into account', () => {
  expect(checkLocation(fix(0.0005), building, limits)).toMatchObject({ result: 'near', limitMetres: 100 })
  expect(checkLocation(fix(0.0005), building, limits).distanceMetres).toBeCloseTo(55.6, 0)
  expect(checkLocation(fix(0.001, 5), building, limits).result).toBe('far') // 111 - 5 > 100
  expect(checkLocation(fix(0.001, 20), building, limits).result).toBe('near') // 111 - 20 < 100
})
test('road: the nearest part counts, not the middle', () => {
  const atEnd = checkLocation(fix(0.0002, 5, 0.049), road, limits) // 5.4 km from the middle, 22 m from the road
  expect(atEnd).toMatchObject({ result: 'near', limitMetres: 50 })
  expect(atEnd.distanceMetres).toBeCloseTo(22.2, 0)
  expect(checkLocation(fix(0.001, 5, 0.049), road, limits).result).toBe('far')
})
test('weak accuracy never proves that someone is there, but can prove that they are not', () => {
  expect(checkLocation(fix(0, 31), building, limits).result).toBe('weak')
  expect(checkLocation(fix(0, 30), building, limits).result).toBe('near')
  expect(checkLocation(fix(0, null), building, limits).result).toBe('weak')
  expect(checkLocation(fix(0.0005, 2000), building, limits).result).toBe('weak')
  expect(checkLocation(fix(0.1, 2000), building, limits).result).toBe('far')
})
test('what is unknown is not guessed', () => {
  expect(checkLocation(null, building, limits)).toEqual({ result: 'noFix', distanceMetres: null, limitMetres: 100 })
  expect(checkLocation(fix(0), null, limits)).toEqual({ result: 'notChecked', distanceMetres: null, limitMetres: null })
  expect(checkLocation(fix(0), building, null).result).toBe('notChecked')
  expect(checkLocation({ ...fix(0), isMock: true }, building, limits).result).toBe('mock')
})

test('a fix is fresh only if it is newer than every one before', async () => {
  const at = (ms: number): Fix => ({ ...fix(0), fixedAt: new Date(ms).toISOString() })
  const start = Date.parse('2026-12-31T06:00:00Z')
  const fixes = createFreshFix(() => start)
  fixes.receive(at(start - 60_000))
  const asked = fixes.next(1000)
  fixes.receive(at(start - 60_000)) // the same one again
  fixes.receive(at(start - 90_000)) // an older one
  fixes.receive(at(start + 1000))
  expect((await asked)?.fixedAt).toBe('2026-12-31T06:00:01.000Z')
  const first = createFreshFix(() => start)
  const asking = first.next(30)
  first.receive(at(start - 60_000)) // the very first one is a saved one
  expect(await asking).toBeNull()
})

const picture = (value: (x: number, y: number) => number, padding = 0) => {
  const [width, height] = [40, 30]
  const row = width * 4 + padding
  const bytes = new Uint8Array(row * height).fill(255)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) bytes.fill(value(x, y), y * row + x * 4, y * row + x * 4 + 3)
  return { buffer: bytes.buffer, width, height, pixelFormat: 'RGBA' }
}
test('blur and light', () => {
  expect(measure(picture((x) => (x % 4 < 2 ? 90 : 160)))?.warnings).toEqual([])
  expect(measure(picture((x) => 100 + x))?.warnings).toEqual(['blurry']) // a soft change, no edges
  expect(measure(picture((x) => (x % 4 < 2 ? 5 : 40)))?.warnings).toEqual(['dark'])
  expect(measure(picture((x) => (x % 4 < 2 ? 200 : 255)))?.warnings).toEqual(['bright'])
  expect(measure(picture((x) => (x % 4 < 2 ? 90 : 160), 16))).toEqual(measure(picture((x) => (x % 4 < 2 ? 90 : 160)))) // rows with padding
  expect(measure({ ...picture(() => 100), pixelFormat: 'unknown' })).toBeNull()
})

test('a phone with the earlier version of the database keeps its reports', async () => {
  phone.reset()
  const { DatabaseSync } = jest.requireActual<typeof import('node:sqlite')>('node:sqlite')
  let store = await openStore('u1')
  await store.close()
  const file = jest.requireActual<typeof import('node:fs')>('node:fs').readdirSync(phone.folder).find((name) => name.endsWith('.db')) ?? ''
  const old = new DatabaseSync(`${phone.folder}/${file}`)
  old.exec('DROP TABLE voice_notes; DROP TABLE taken_photos; DROP TABLE drafts; DROP TABLE queue; DROP TABLE reports; CREATE TABLE reports (id TEXT PRIMARY KEY, work_id TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL); PRAGMA user_version = 1;')
  old.prepare('INSERT INTO reports VALUES (?, ?, ?, ?)').run('r', 'W1', JSON.stringify(samplePayload('r')), '2026-12-31T06:00:00Z')
  old.close()
  store = await openStore('u1')
  expect(await store.listReports()).toHaveLength(1)
  expect(await store.listPhotos()).toEqual([])
  await store.close()
  phone.remove()
})
