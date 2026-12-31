// One invented report to review, for tests only. It is near 0,0, which is in the sea. The unit tests use it too.
import type { Page } from '@playwright/test'

type Check = { kind: string; match: { takenAt: string | null; workId: string | null; workName: string | null; isSameWeek: boolean } | null }
export const match = (extra: object = {}) => ({ takenAt: '2026-12-17T06:00:00Z', workId: 'W1', workName: 'SAMPLE building', isSameWeek: false, ...extra })
export const makePhoto = (id: string, viewpointId: string, extra: object = {}) => ({
  id, viewpointId, reportState: 'Reported, awaiting review', takenBy: 'SAMPLE EA' as string | null, takenAt: '2026-12-28T06:00:00Z' as string | null, syncedAt: '2026-12-28T12:30:00Z',
  location: { latitude: 0.1003, longitude: 0.1002 } as object | null, accuracyMetres: 12 as number | null, distanceMetres: 40 as number | null, nearestPoint: { latitude: 0.1, longitude: 0.1 } as object | null, checks: [] as Check[] | null, ...extra,
})
const old = { reportState: 'Accepted', takenAt: '2026-12-17T06:00:00Z', syncedAt: '2026-12-17T07:00:00Z', takenBy: 'SAMPLE EA earlier' }
export function makeReview() {
  return {
    id: 'r2', state: 'Reported, awaiting review', week: { from: '2026-12-24', to: '2026-12-30' }, submittedBy: { id: 'u-ea', name: 'SAMPLE EA' }, syncedAt: '2026-12-28T12:30:00Z',
    work: { id: 'W1', name: 'SAMPLE building', layer: 'structures', type: 'School', villages: ['SAMPLE village'], mandal: 'SAMPLE mandal', status: 'In progress', geometry: { type: 'Point', coordinates: [0.1, 0.1] } as object | null },
    report: {
      reportedAt: '2026-12-28T06:10:00Z', stage: 'Roof slab' as string | null, progressPercent: 60 as number | null, expenditure: '1250000.50' as string | null, workDone: 'SAMPLE roof steel tied', bottleneck: 'SAMPLE cement late' as string | null, nextAction: 'SAMPLE cast slab',
      quantities: [{ item: 'Concrete', done: 2.4, planned: 10, unit: 'm³' }, { item: 'Doors', done: 2, planned: null, unit: null }],
    },
    lastAccepted: {
      reportedAt: '2026-12-17T06:10:00Z', stage: 'Walls', progressPercent: 55, expenditure: '1000000.25', workDone: 'SAMPLE walls done', bottleneck: null, nextAction: 'SAMPLE cast slab',
      quantities: [{ item: 'Concrete', done: 2.1, planned: 10, unit: 'm³' }, { item: 'Bricks', done: 900, planned: null, unit: null }],
    } as object | null,
    viewpoints: [
      { id: 'front', name: 'Front', current: makePhoto('front-now', 'front', { checks: [{ kind: 'very_similar', match: match() }, { kind: 'dark', match: null }] }) as object | null, lastAccepted: makePhoto('front-old', 'front', old) as object | null },
      { id: 'back', name: 'Back', current: null as object | null, lastAccepted: makePhoto('back-old', 'back', old) as object | null },
    ],
    decision: null as object | null, canDecide: true,
  }
}

const drawing = (id: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#bcd"/><rect y="430" width="800" height="170" fill="#9a8"/><rect x="200" y="230" width="400" height="200" fill="#c96"/>${id.endsWith('now') ? '<path d="M170 230L400 90L630 230z" fill="#833"/>' : ''}<text x="30" y="60" font-size="40">SAMPLE ${id}</text></svg>`
export interface ReviewServer { review: ReturnType<typeof makeReview>; links: string[]; posts: unknown[]; expired: Set<string> }

/** Stores one decision and refuses a second, as the real server must. Several pages may share one server. */
export async function serveReview(page: Page, server: ReviewServer, officer = 'SAMPLE AE') {
  await page.route(/\/api\/v1\/(reviews|photos)\/|\/signed\//, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    const link = /^\/photos\/([^/]+)\/url$/.exec(path)
    if (link?.[1]) {
      server.links.push(link[1])
      return route.fulfill({ json: { url: `/signed/${link[1]}/${server.links.length}` } })
    }
    const signed = /^\/signed\/([^/]+)\//.exec(path)
    if (signed?.[1]) {
      if (server.expired.delete(path) || server.expired.has(signed[1])) return route.fulfill({ status: 403, body: 'expired' })
      return route.fulfill({ contentType: 'image/svg+xml', body: drawing(signed[1]) })
    }
    if (path === '/reviews/r2/decision') {
      const body = route.request().postDataJSON() as { decision: string; reason?: string; deadline?: string }
      server.posts.push(body)
      if (server.review.decision) return route.fulfill({ status: 409, json: { code: 'ALREADY_DECIDED', message: 'Already decided', requestId: 'q1' } })
      const result = body.decision === 'accept' ? 'Accepted' : 'Returned'
      server.review.decision = { result, decidedBy: officer, decidedAt: '2026-12-31T06:00:00Z', reason: body.reason ?? null, deadline: body.deadline ?? null }
      server.review.state = result
      return route.fulfill({ json: {} })
    }
    return route.fulfill(path === '/reviews/r2' ? { json: server.review } : { status: 404, json: {} })
  })
}
export const makeServer = (): ReviewServer => ({ review: makeReview(), links: [], posts: [], expired: new Set() })
