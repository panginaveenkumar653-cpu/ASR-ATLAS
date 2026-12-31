// Invented proposals, road damage and data-quality items, for tests only. All places are near 0,0, in the sea.
import type { Page } from '@playwright/test'
import type { Item } from './fakeAtlas'

const listOf = (items: unknown[]) => ({ items, total: items.length, nextCursor: null })
export const record = (id: string, extra: object = {}) => ({ id, workId: null as string | null, layer: 'roads', name: null as string | null, type: 'BT', villages: ['SAMPLE village'], gp: 'SAMPLE GP', mandal: 'SAMPLE mandal', ...extra })
export const item = (id: string, extra: object = {}) => ({
  id, records: [record(`R${id}`)], label: null as string | null, oldValue: null as string | null, noteText: null as string | null, suggestion: null as object | null, history: [] as object[], canDecide: true, ...extra,
})
export const makeQuality = (): Record<string, ReturnType<typeof item>[]> => ({
  'repeated-ids': [item('a', { label: 'SRC-7', records: [record('S1', { layer: 'structures', name: 'SAMPLE one' }), record('S2', { layer: 'structures', name: 'SAMPLE two' })] })],
  'duplicate-lines': [item('b', { records: [record('R1', { lengthMetres: 4200 }), record('R2', { lengthMetres: 4150 })] })],
  'missing-road-names': [item('c'), item('d'), item('e')],
  'unmatched-works': [item('f', { records: [record('R9', { workId: 'W9', name: 'SAMPLE work' })], suggestion: { villageId: 'H5', name: 'SAMPLE village 5', gp: 'SAMPLE GP', mandal: 'SAMPLE mandal', distanceMetres: 640 } }), item('g')],
  'unmapped-records': [item('h', { records: [record('S3', { layer: 'structures', name: 'SAMPLE building' })] }), item('i')],
  'note-values': [item('j', { label: 'Length', oldValue: '4.2 km', noteText: 'SAMPLE note: length 4.2 km' })],
})
export const makeDamage = (extra: object = {}) => ({
  id: 'D1', state: 'Open', road: { id: 'R1', workId: 'W1', name: 'SAMPLE shared road', type: 'BT', villages: ['SAMPLE village'], mandal: 'SAMPLE mandal' },
  from: { latitude: 0.115, longitude: 0.1025 } as object | null, to: { latitude: 0.12, longitude: 0.105 } as object | null, fromChainageMetres: 1200 as number | null, toChainageMetres: 1500 as number | null,
  geometry: { type: 'LineString', coordinates: [[0.1025, 0.115], [0.105, 0.12]] } as object | null, description: 'SAMPLE washed out edge', passability: 'SAMPLE light vehicles only', photos: [{ id: 'd1', takenAt: null }] as object[],
  owner: { name: 'SAMPLE owner', phone: null } as object | null, deadline: '2027-01-10', isOverdue: false, reportedBy: 'SAMPLE EA', reportedAt: '2026-12-29T06:00:00Z', repairs: [] as object[], canRepair: true, canVerify: true, ...extra,
})
export const makeProposal = (extra: object = {}) => ({
  id: 'P1', name: 'SAMPLE new hamlet', gp: 'SAMPLE GP', mandal: 'SAMPLE mandal', households: null as number | null, reason: 'SAMPLE reason', state: 'Waiting',
  location: { latitude: 0.2, longitude: 0.2, source: 'device', accuracyMetres: 9 } as object | null, proposedBy: 'SAMPLE EA', proposedAt: '2026-12-30T06:00:00Z',
  differentFrom: [] as object[], differentReason: null as string | null, decision: null as object | null, canDecide: true, ...extra,
})

export interface FieldServer { user: { id: string; role: string }; proposals: ReturnType<typeof makeProposal>[]; damage: ReturnType<typeof makeDamage>[]; quality: ReturnType<typeof makeQuality>; decided: Record<string, ReturnType<typeof item>[]>; posts: { path: string; body: Record<string, unknown> }[]; photos: number }
export const makeFieldServer = (): FieldServer => ({ user: { id: 'u1', role: 'AE_AEE' }, proposals: [], damage: [], quality: makeQuality(), decided: {}, posts: [], photos: 0 })
const now = '2026-12-31T06:00:00Z'

/** Call it after serveAtlas, with its items: an approved proposal becomes one of them, as in the real database. */
export async function serveField(page: Page, server: FieldServer, items: Item[]) {
  const near = (latitude: number, longitude: number) => items.filter((each) => each.layer === 'habitations' && each.at && Math.hypot(each.at[0] - longitude, each.at[1] - latitude) * 111_195 < 1000)
  await page.route(/\/api\/v1\/(me|filters|proposals|damage-records|data-quality|field\/photos)(\/|\?|$)/, (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace('/api/v1', '')
    const isPost = route.request().method() === 'POST'
    if (path === '/field/photos') { server.photos += 1; return route.fulfill({ json: { id: `sent${server.photos}` } }) }
    const body = (isPost ? route.request().postDataJSON() : {}) as Record<string, unknown>
    if (isPost) server.posts.push({ path, body })
    const conflict = () => route.fulfill({ status: 409, json: { code: 'CONFLICT', message: 'Changed', requestId: 'q' } })
    const [, , id = '', action] = path.split('/')
    if (path === '/me') return route.fulfill({ json: { ...server.user, name: 'SAMPLE officer', jurisdiction: { name: 'SAMPLE area' } } })
    if (path === '/filters') {
      const mandals = [...new Map(items.map((each) => [each.mandalId, String(each.mandal)]))].map(([value, label]) => ({ value, label }))
      return route.fulfill({ json: { mandal: mandals, gp: mandals.map(({ value }) => ({ value: `g${value}`, label: `SAMPLE GP ${value}`, mandal: value })), officer: [{ value: 'o1', label: 'SAMPLE owner' }], passability: [{ value: 'light', label: 'SAMPLE light vehicles only' }, { value: 'closed', label: 'SAMPLE closed' }] } })
    }
    if (path === '/proposals/check') {
      return route.fulfill({ json: { items: near(Number(body.latitude), Number(body.longitude)).map((each) => ({ id: each.id, kind: 'village', name: each.name, gp: each.gp, mandal: each.mandal, distanceMetres: Math.round(Math.hypot((each.at?.[0] ?? 0) - Number(body.longitude), (each.at?.[1] ?? 0) - Number(body.latitude)) * 111_195) })) } })
    }
    if (path === '/proposals' && isPost) {
      const answered = (body.differentFrom as { id: string }[]).map((other) => other.id)
      if (near(Number(body.latitude), Number(body.longitude)).some((each) => !answered.includes(each.id))) return conflict()
      server.proposals.push(makeProposal({ id: `P${server.proposals.length + 1}`, name: body.name, reason: body.reason, households: body.households, location: { latitude: body.latitude, longitude: body.longitude, source: body.locationSource, accuracyMetres: body.accuracyMetres } }))
      return route.fulfill({ json: {} })
    }
    if (path === '/proposals') return route.fulfill({ json: listOf(server.proposals.filter(({ state }) => !url.searchParams.get('state') || state === url.searchParams.get('state'))) })
    if (path.startsWith('/proposals/')) {
      const proposal = server.proposals.find((each) => each.id === id)
      if (!proposal || proposal.decision) return conflict()
      proposal.state = body.decision === 'approve' ? 'Approved' : 'Rejected'
      proposal.decision = { note: body.note, decidedBy: 'SAMPLE officer', decidedAt: now }
      if (body.decision === 'approve') items.push({ ...record(proposal.id), layer: 'habitations', name: proposal.name, status: null, sourceStatus: null, access: 'Unknown', department: 'd1', mandalId: 'm0', mandal: 'SAMPLE mandal 0', at: [0.2, 0.2] })
      return route.fulfill({ json: {} })
    }
    if (path === '/damage-records' && isPost) {
      const map = body.from ? { from: body.from, to: body.to, fromChainageMetres: null, toChainageMetres: null } : { from: null, to: null, geometry: null, fromChainageMetres: body.fromChainageMetres, toChainageMetres: body.toChainageMetres }
      server.damage.push(makeDamage({ id: `D${server.damage.length + 1}`, description: body.description, photos: (body.photoIds as string[]).map((photo) => ({ id: photo, takenAt: null })), ...map }))
      return route.fulfill({ json: {} })
    }
    if (path === '/damage-records') {
      const [state, only, workId] = ['state', 'id', 'workId'].map((name) => url.searchParams.get(name))
      return route.fulfill({ json: listOf(server.damage.filter((each) => (!only || each.id === only) && (!workId || each.road.workId === workId) && (state === 'not_closed' ? each.state !== 'Closed' : state === 'closed' ? each.state === 'Closed' : state === 'awaiting_check' ? each.state.startsWith('Repaired') : true))) })
    }
    if (path.startsWith('/damage-records/')) {
      const damage = server.damage.find((each) => each.id === id)
      if (!damage) return conflict()
      if (action === 'repair') {
        damage.state = 'Repaired, awaiting check'
        damage.repairs.push({ id: `x${damage.repairs.length}`, note: body.note, photos: (body.photoIds as string[]).map((photo) => ({ id: photo, takenAt: null })), repairedBy: { id: server.user.id, name: 'SAMPLE repairer' }, repairedAt: now, check: null })
      } else {
        const repair = damage.repairs.at(-1) as { check: object | null }
        repair.check = { result: body.result === 'pass' ? 'Passed' : 'Failed', note: body.note, checkedBy: 'SAMPLE checker', checkedAt: now }
        damage.state = body.result === 'pass' ? 'Closed' : 'Open'
      }
      return route.fulfill({ json: {} })
    }
    const list = server.quality[id] ?? []
    if (!isPost) return route.fulfill({ json: listOf(url.searchParams.get('state') === 'decided' ? server.decided[id] ?? [] : list) })
    const found = list.find((each) => each.id === action)
    if (!found) return conflict()
    server.quality[id] = list.filter((each) => each !== found)
    found.history.push({ id: 'x', decision: body.decision, oldValue: body.oldValue, newValue: body.newValue, user: 'SAMPLE officer', reason: body.reason, at: now })
    ;(server.decided[id] ??= []).push(found)
    return route.fulfill({ json: {} })
  })
  await page.route(/\/api\/v1\/exports\/records\?check=/, (route) => {
    const ask = new URL(route.request().url()).searchParams
    const total = (ask.get('state') === 'decided' ? server.decided : server.quality)[ask.get('check') ?? '']?.length ?? 0
    return route.fulfill({ contentType: 'text/csv', headers: { 'X-Total-Count': String(total) }, body: 'id' })
  })
}
