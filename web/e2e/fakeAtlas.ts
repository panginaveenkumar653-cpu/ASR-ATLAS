// An invented atlas for the browser tests only. All places are near 0,0, which is in the sea.
import type { Page } from '@playwright/test'

export const LAYERS = ['habitations', 'roads', 'structures']
const STATUSES = ['Not started', 'In progress', 'Halted', 'Completed, handover pending', 'Handed over']
const ACCESS = ['Connected', 'Suspected unconnected', 'Confirmed unconnected', 'Unknown']
const DEPARTMENTS = ['d1', 'd2', 'd3']

export interface Item { layer: string; department: string; at: [number, number] | null; mandalId: string; id: string; name: string | null; status: string | null; [key: string]: unknown }

function makeItems(size: number): Item[] {
  let seed = 7
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  return LAYERS.flatMap((layer) => Array.from({ length: size }, (_, index): Item => {
    const mandal = index % 11
    return {
      layer, id: `${layer[0]?.toUpperCase()}${index}`, name: layer === 'roads' && index % 3 === 0 ? null : `SAMPLE ${layer} ${index}`, type: 'Sample type',
      villages: ['SAMPLE village 1', 'SAMPLE village 2'], gp: `SAMPLE GP ${mandal}`, mandal: `SAMPLE mandal ${mandal}`, mandalId: `m${mandal}`,
      status: layer === 'habitations' ? null : STATUSES[index % 5] ?? null, sourceStatus: null, access: layer === 'habitations' ? ACCESS[index % 4] : null,
      workId: layer === 'habitations' ? null : `w${index}`, department: DEPARTMENTS[index % 3] ?? '',
      at: index % 50 === 7 ? null : [(mandal % 4) * 0.3 + random() * 0.25, Math.floor(mandal / 4) * 0.3 + random() * 0.25],
    }
  }))
}

const clean = ({ at: _at, department: _department, mandalId: _mandalId, ...record }: Item) => record
function toFeature(item: Item) {
  const [x, y] = item.at ?? [0, 0]
  const geometry = item.layer === 'roads'
    ? { type: 'LineString', coordinates: Array.from({ length: 40 }, (_, step) => [x + step * 0.0008, y + Math.sin(step / 5) * 0.004]) }
    : { type: 'Point', coordinates: [x, y] }
  return { type: 'Feature', geometry, properties: clean(item) }
}

const metresBetween = ([x1, y1]: [number, number], [x2, y2]: [number, number]) => Math.round(Math.hypot(x2 - x1, y2 - y1) * 111_195) // near 0,0
export function nearbyOf(items: Item[], village: Item, km: number) {
  const { at } = village
  const found = !at ? [] : items.filter((item) => item.layer !== 'habitations' && item.at && metresBetween(at, item.at) <= km * 1000).map((item) => {
    const index = Number(item.id.slice(1))
    const isExisting = item.layer === 'structures' && index % 7 === 0
    const person = (role: string) => (index % 4 === 0 ? null : { name: `SAMPLE ${role}`, phone: index % 4 === 1 ? null : '+910000000000' })
    return {
      ...clean(item), geometry: toFeature(item).geometry, relation: index % 3 === 0 ? 'linked' : 'nearby', department: `SAMPLE ${item.department}`,
      ...(isExisting ? { status: 'Existing, no active work', workId: null } : {}),
      progressPercent: index % 2 ? 40 : null, cost: index % 2 ? '1234567.50' : null, isOverdue: index % 9 === 0 && !isExisting, lastUpdateAt: index % 2 ? '2026-12-01T06:30:00Z' : null,
      straightMetres: metresBetween(at, item.at ?? at), roadMetres: index % 5 === 0 ? 9_000 : null, isVeryFar: false,
      people: { contractor: person('contractor'), ea: person('EA'), aeAee: person('AE'), dee: person('DEE'), ee: person('EE') },
    }
  })
  const count = (...statuses: string[]) => found.filter(({ status }) => statuses.includes(String(status))).length
  return { found, counts: { completed: count('Completed, handover pending', 'Handed over'), inProgress: count('In progress'), halted: count('Halted'), notStarted: count('Not started'), existing: count('Existing, no active work'), notRecorded: count('null') } }
}

export const aboutVillage = (items: Item[], village: Item) => {
  const { at } = village
  const spot = ([longitude, latitude]: [number, number]) => ({ longitude, latitude })
  const facility = (type: string, metres: number, extra: object = {}) => ({ type, nearest: at && {
    id: type, name: `SAMPLE ${type}`, village: 'SAMPLE village 2', condition: 'Good', straightMetres: metres, roadMetres: null, isVeryFar: false, location: spot([at[0] + metres / 111_195, at[1]]), ...extra } })
  return {
    id: village.id, name: village.name, gp: village.gp, mandal: village.mandal, access: village.access, location: at && spot(at), doliStatus: null, canDecideAccess: true,
    mapCheck: { access: 'Suspected unconnected', checkedAt: '2026-12-01T06:30:00Z' },
    accessDecisions: [{ id: 'd1', access: 'Unknown', note: 'SAMPLE note', decidedBy: 'SAMPLE engineer', decidedAt: '2026-12-10T06:30:00Z' }],
    nearestRoad: { name: null, surface: 'BT', straightMetres: 740, roadMetres: null, isVeryFar: false },
    facilities: [facility('school', 420), facility('college', 9_400), facility('anganwadi', 150), facility('phc', 4_100, { roadMetres: 6_300 }), facility('hospital', 31_000, { isVeryFar: true }), facility('water_point', 90, { name: null, condition: null }), { type: 'police_station', nearest: null }],
    nearestVillages: !at ? [] : items.filter((item) => item.layer === 'habitations' && item !== village && item.at).map((item) => ({
      id: item.id, name: item.name, gp: item.gp, mandal: item.mandal, access: item.access, location: spot(item.at ?? at), straightMetres: metresBetween(at, item.at ?? at), roadMetres: null, isVeryFar: false,
    })).sort((a, b) => a.straightMetres - b.straightMetres).slice(0, 8),
  }
}
/** PHC: connected. School: the lines do not join up. */
export const routesOf = ({ at }: Item) => ({ items: [
  { type: 'phc', facilityId: 'phc', route: at && { state: 'connected', roadMetres: 6_300, startGapMetres: 740, geometry: { type: 'LineString', coordinates: [[at[0], at[1] + 0.006], [at[0] + 0.01, at[1] + 0.02], [at[0] + 0.03, at[1] + 0.012], [at[0] + 4_100 / 111_195, at[1]]] } } },
  { type: 'school', facilityId: 'school', route: { state: 'not_connected' } },
] })
const priorityOf = (items: Item[]) => items.map((item, index) => ({
  ...clean(item), rank: index + 1, score: 90 - index, confidence: index % 2 ? 'medium' : 'high',
  reasons: { distance: { straightMetres: 740 + index, points: 30 }, doli: { status: index % 2 ? null : 'SAMPLE Doli in use', points: index % 2 ? null : 25 }, households: { count: 42, points: 20 }, facilities: { phcMetres: 4_100, schoolMetres: 420, points: 10 } },
}))
const draftWeights = { approved: false, approvedBy: null, approvedAt: null, items: [['distance', 35], ['doli', 25], ['households', 20], ['facilities', 20]].map(([factor, weight]) => ({ factor, weight, rule: 'SAMPLE rule' })) }

const visits = Array.from({ length: 3 }, (_, index) => ({
  id: `v${index}`, happenedAt: `2026-12-${20 - index}T06:30:00Z`, engineer: 'SAMPLE engineer', workId: 'w1', workName: 'SAMPLE work', note: 'SAMPLE visit note', reportState: 'Accepted',
  photos: index === 1 ? [] : [{ id: `p${index}`, takenAt: `2026-12-${20 - index}T06:00:00Z`, viewpoint: 'SAMPLE viewpoint' }],
}))

export async function serveAtlas(page: Page, { size = 300, items = makeItems(size), baseMap = 'works' }: { size?: number; items?: Item[]; baseMap?: 'works' | 'fails' } = {}) {
  await page.route('https://basemap.invalid/**', (route) => {
    if (baseMap === 'fails') return route.abort()
    return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {
      version: 8, layers: [{ id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#dfe9d8' } }],
      sources: { land: { type: 'geojson', attribution: 'SAMPLE base map credit', data: { type: 'Polygon', coordinates: [[[-1, -1], [2, -1], [2, 2], [-1, 2], [-1, -1]]] } } },
    } })
  })
  await page.route('**/sample/photos/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#9ab"/></svg>' }))
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url())
    const ask = url.searchParams
    const layers = ask.get('layers')?.split(',') ?? []
    const found = items.filter((item) => layers.includes(item.layer) && (!ask.get('mandal') || item.mandalId === ask.get('mandal')) &&
      (!ask.get('status') || item.status === ask.get('status')) && (!ask.get('department') || item.department === ask.get('department')))
    const mapped = found.filter((item) => item.at)
    const path = url.pathname.replace('/api/v1', '')
    const options = (values: string[]) => values.map((value) => ({ value, label: `SAMPLE ${value}` }))
    const [, villageId, part] = /^\/habitations\/([^/]+)(?:\/(.+))?$/.exec(path) ?? []
    const village = items.find((item) => item.layer === 'habitations' && item.id === villageId)
    if (village) {
      if (!part) return route.fulfill({ json: aboutVillage(items, village) })
      if (part === 'routes') return route.fulfill({ json: routesOf(village) })
      if (part === 'timeline') return route.fulfill({ json: { items: visits, total: 3, nextCursor: null } })
      if (part === 'nearby') {
        const { found: near, counts } = nearbyOf(items, village, Number(ask.get('km')))
        const start = Number(ask.get('cursor') ?? 0) // small pages, so that the page has to ask for all of them
        return route.fulfill({ json: { counts, items: near.slice(start, start + 20), total: near.length, nextCursor: start + 20 < near.length ? String(start + 20) : null } })
      }
    }
    if (path.startsWith('/photos/')) return route.fulfill({ json: { url: `/sample${path}.svg` } })
    switch (path) {
      case '/me': return route.fulfill({ json: { id: 'u1', name: 'SAMPLE officer', role: 'DISTRICT_OFFICER', jurisdiction: { name: 'SAMPLE district' } } })
      case '/config': return route.fulfill({ json: { releaseVersion: 'sample-1', cutOffDate: '2026-12-31' } })
      case '/filters': return route.fulfill({ json: { mandal: options(Array.from({ length: 11 }, (_, index) => `m${index}`)), status: options(STATUSES), department: options(DEPARTMENTS), contractor: [] } })
      case '/access-priority': {
        const villages = items.filter((item) => item.layer === 'habitations' && (!ask.get('mandal') || item.mandalId === ask.get('mandal')))
        const start = Number(ask.get('cursor') ?? 0)
        return route.fulfill({ json: { weights: draftWeights, items: priorityOf(villages).slice(start, start + 25), total: villages.length, nextCursor: start + 25 < villages.length ? String(start + 25) : null } })
      }
      case '/damage-records': return route.fulfill({ json: { items: [], total: 0, nextCursor: null } })
      case '/atlas/summary': return route.fulfill({ json: { total: found.length, mapped: mapped.length, unmapped: found.length - mapped.length } })
      case '/atlas/map': return route.fulfill({ json: { type: 'FeatureCollection', features: mapped.map(toFeature) } })
      case '/atlas/records': {
        const list = ask.get('mapped') === 'false' ? found.filter((item) => !item.at) : found
        const start = Number(ask.get('cursor') ?? 0)
        return route.fulfill({ json: { items: list.slice(start, start + 25).map(clean), total: list.length, nextCursor: start + 25 < list.length ? String(start + 25) : null } })
      }
      case '/exports/records': return route.fulfill({ contentType: 'text/csv', headers: { 'X-Total-Count': String(found.length) }, body: ['id', ...found.map(({ id }) => id)].join('\n') })
      case '/search': return route.fulfill({ json: { items: items.filter(({ name }) => name?.toLowerCase().includes(ask.get('q')?.toLowerCase() ?? '')).slice(0, 10).map((item) => ({ kind: item.layer === 'habitations' ? 'village' : item.layer === 'roads' ? 'road' : 'building', ...clean(item) })) } })
      default: return route.fulfill({ status: 404, json: {} })
    }
  })
  return items
}
