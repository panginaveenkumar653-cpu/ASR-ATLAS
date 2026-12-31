import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from './api/client'
import { AppError } from './api/errors'
import { dayText, distanceText, indianDay, timeText } from './lib/format'
import { distanceMetres } from './lib/geometry'
import { sortRound, workName, workSchema } from './round/model'
import { updateRound } from './round/sync'
import { openStore } from './storage/database'
import { createKeeper, loadTokens } from './storage/secrets'
import { phone } from './test/phone'
import { emptyForm } from './report/form'
import { samplePayload } from './test/report'
import { makeServer, makeWork } from './test/server'
import { z } from 'zod'
import { login } from './api/client'
import { needingReview, places } from './strings'
import { en } from './strings/en'
import { reviewed, te } from './strings/te'
import { colors, TOUCH } from './ui/theme'

const API = 'https://api.invalid/api/v1'
let server: ReturnType<typeof makeServer>
beforeEach(() => { phone.reset(); server = makeServer(); global.fetch = server.fetch as unknown as typeof fetch })
afterEach(() => phone.remove())
async function start() {
  let expired = 0
  const keeper = createKeeper(await login(API, 'ravi', 'right'), () => { expired += 1 })
  return { keeper, client: createClient(API, keeper), expired: () => expired }
}

test('requests that fail together share one refresh, and the new token is saved before it is used', async () => {
  const { client } = await start()
  server.expireAccess()
  const savedAtUse: (string | undefined)[] = []
  const real = global.fetch
  global.fetch = (async (...args: Parameters<typeof fetch>) => { if (String(args[0]).endsWith('/me')) savedAtUse.push(phone.secrets.get('tokens')); return real(...args) }) as typeof fetch
  await Promise.all([1, 2, 3].map(() => client.request('/me', z.unknown())))
  expect(server.asked.filter(({ path }) => path === '/auth/refresh')).toHaveLength(1)
  expect(savedAtUse.slice(3).every((saved) => saved?.includes('"refreshToken":"r2"'))).toBe(true)
  expect(await loadTokens()).toEqual({ accessToken: 'a2', refreshToken: 'r2' })
  expect(server.liveRefreshTokens()).toEqual(['r2'])
})
test('only a clear refusal ends the sign-in', async () => {
  const { client, keeper, expired } = await start()
  server.expireAccess(); server.isRefreshDown = true
  await expect(client.request('/me', z.unknown())).rejects.toMatchObject({ kind: 'unreachable' })
  expect(keeper.get()).not.toBeNull()
  server.isRefreshDown = false; server.endSessions()
  await expect(client.request('/me', z.unknown())).rejects.toMatchObject({ kind: 'signedOut' })
  expect([keeper.get(), expired()]).toEqual([null, 1])
})
test('a refresh that ends after logout saves nothing', async () => {
  const { client, keeper } = await start()
  server.expireAccess()
  const late = client.request('/me', z.unknown()).catch((error: unknown) => error)
  await keeper.close()
  expect(await late).toBeInstanceOf(AppError)
  expect(phone.secrets.has('tokens')).toBe(false)
})

test('a round of several pages is saved whole; a break in the middle keeps the older round', async () => {
  const { client } = await start()
  const store = await openStore('u1')
  server.pageSize = 2
  server.rounds.u1 = ['A', 'B', 'C', 'D', 'E'].map((id) => makeWork(id))
  server.brokenPhotos.add('p-B')
  await updateRound(client, store)
  expect((await store.getRound()).works.map(({ id }) => id)).toEqual(['A', 'B', 'C', 'D', 'E'])
  expect((await store.getRound()).missingPhotos).toBe(1)
  server.rounds.u1 = ['A', 'F', 'G'].map((id) => makeWork(id))
  const real = global.fetch
  global.fetch = (async (...args: Parameters<typeof fetch>) => { if (String(args[0]).includes('cursor=')) throw new TypeError('gone'); return real(...args) }) as typeof fetch
  await expect(updateRound(client, store)).rejects.toMatchObject({ kind: 'unreachable' })
  expect((await store.getRound()).works).toHaveLength(5)
  global.fetch = real
  await updateRound(client, store)
  expect((await store.getRound()).works.map(({ id }) => id)).toEqual(['A', 'F', 'G'])
  expect(await store.getPhoto('p-B')).toBeNull()
  expect(await store.getPhoto('p-F')).toBeTruthy()
  // The token is for our server only.
  expect(server.asked.filter(({ path }) => path.startsWith('/signed')).every(({ token }) => token === null)).toBe(true)
  await store.close()
})
test('a report is written once, and a new round does not touch it', async () => {
  const store = await openStore('u1')
  await store.saveReport(samplePayload('r'), emptyForm)
  await store.saveReport(samplePayload('r', [], { workDone: 'SAMPLE second' }), emptyForm)
  await store.saveRound([], '2026-12-31T06:00:00Z')
  expect((await store.listReports()).map(({ payload }) => payload.workDone)).toEqual(['SAMPLE work'])
  await store.close()
})

test('overdue first, then nearest; without a location by due date; unknown last', () => {
  const works = [
    makeWork('far', { geometry: { type: 'Point', coordinates: [0.3, 0.1] } }), makeWork('none', { geometry: null, dueDate: null }),
    makeWork('road', { geometry: { type: 'LineString', coordinates: [[0, 0.101], [0.5, 0.101]] }, dueDate: '2099-05-01' }), makeWork('late', { dueDate: '2026-12-30', geometry: { type: 'Point', coordinates: [1, 1] } }), makeWork('today', { dueDate: '2026-12-31' }),
  ].map((work) => workSchema.parse(work))
  const order = (here: { latitude: number; longitude: number } | null) => sortRound(works, here, '2026-12-31').map(({ work }) => work.id)
  expect(order({ latitude: 0.1, longitude: 0.1 })).toEqual(['late', 'road', 'today', 'far', 'none'])
  expect(order(null)).toEqual(['late', 'today', 'far', 'road', 'none'])
})
test('distance to a building and to the nearest part of a road', () => {
  const here = { latitude: 0, longitude: 0 }
  expect(distanceMetres(here, { type: 'Point', coordinates: [0, 1] })).toBeCloseTo(111_195, -1)
  expect(distanceMetres(here, { type: 'LineString', coordinates: [[-1, 0.01], [1, 0.01]] })).toBeCloseTo(1112, 0)
  expect(distanceMetres(here, { type: 'MultiLineString', coordinates: [[[1, 1], [2, 1]], [[0.001, -1], [0.001, 1]]] })).toBeCloseTo(111.2, 0)
})
test('dates are Indian, and what is missing is "Not recorded"', () => {
  expect(timeText('2026-12-31T19:00:00Z')).toBe('1 Jan 2027, 12:30 am')
  expect(dayText('2027-01-04')).toBe('4 Jan 2027')
  expect([dayText(null), dayText('2027-01-04T10:00:00'), distanceText(null)]).toEqual(['Not recorded', 'Not recorded', 'Not recorded'])
  expect(indianDay(new Date('2026-12-31T19:00:00Z'))).toBe('2027-01-01')
  expect([distanceText(999.7), distanceText(420), distanceText(1540)]).toEqual(['1 km', '420 m', '1.5 km'])
  expect(workName(workSchema.parse(makeWork('R7', { layer: 'roads', name: null, type: 'BT' })))).toBe('Road name not recorded (BT, SAMPLE village, ID R7)')
})

const light = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, index) => sum + part * ([0.2126, 0.7152, 0.0722][index] ?? 0), 0)
test('text can be read in sunlight, and buttons are large', () => {
  const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const { ink, muted, white, ground, brand, halted, haltedGround, warn, warnGround } = colors
  for (const [text, back] of [[ink, white], [ink, ground], [muted, white], [muted, ground], [white, brand], [brand, white], [white, ink], [halted, haltedGround], [ink, haltedGround], [muted, haltedGround], [warn, warnGround]] as const) expect(contrast(text, back)).toBeGreaterThanOrEqual(7)
  expect(TOUCH).toBeGreaterThanOrEqual(48)
})
test('Telugu: every text is there, in Telugu, with every name and number of the English one', () => {
  const read = (all: unknown, place: string) => place.split('.').reduce<unknown>((part, name) => (part as Record<string, unknown>)[name], all)
  const list = places()
  expect(list).toEqual(places(en))
  const wrong = list.filter((place) => {
    const [a, b] = [read(en, place), read(te, place)]
    if (typeof a === 'string' && typeof b === 'string') return !(place.startsWith('language.') || /[\u0C00-\u0C7F]/.test(b))
    if (typeof a !== 'function' || typeof b !== 'function') return true
    return [[1, 1, 1], [41, 57, 63], ['«a»', '«b»', '«c»']].some((args) => {
      const [english, telugu] = [String(a(...args)), String(b(...args))]
      return !/[\u0C00-\u0C7F]|^[^A-Za-z]*$/.test(telugu.replace(/«.»/g, '')) || (typeof args[0] === 'string' && args.some((arg) => english.includes(String(arg)) !== telugu.includes(String(arg))))
    })
  })
  expect(wrong).toEqual([])
  expect(reviewed.filter((place) => !list.includes(place))).toEqual([]) // a mark on a text that does not exist
  expect(needingReview()).toHaveLength(list.length - reviewed.length)
})
test('all text is in the strings file', () => {
  const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(folder, entry.name)) : /(?<!test)\.tsx$/.test(entry.name) ? [join(folder, entry.name)] : []))
  const found = files(__dirname).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/<(?:Title|Body|Heading|Notice|Tag|Text)(?: [^>]*)?>\s*[A-Za-z][^<{]*<|(?:title|label|accessibilityLabel)="[^"]+"/g)].map(([text]) => `${file}: ${text}`))
  expect(found).toEqual([])
})
