// One invented work, for tests only. It is near 0,0, which is in the sea. The unit tests use it too.
import type { Page } from '@playwright/test'

export const officer = { name: 'SAMPLE officer', phone: '+91 00000 00000' }
export const payment = (id: string, amount: string | null) => ({ id, reference: `PAY-${id}`, date: '2026-10-05', amount })
export const bill = (id: string, netPassed: string | null, payments: ReturnType<typeof payment>[] | null) => ({ id, number: id, date: '2026-09-20', certifiedAmount: '600000.00', netPassed, desk: 'SAMPLE accounts desk', payments })
const issue = (id: string, extra: object) => ({
  id, reason: `SAMPLE bottleneck ${id}`, owner: officer, openedAt: '2026-11-20T06:00:00Z', dueDate: '2026-12-20', daysOpen: 41, isOverdue: true, status: 'open', closedAt: null as string | null,
  closedBy: null as string | null, closureProof: null as string | null, canClose: true, ...extra,
})
export function makeWork() {
  return {
    id: 'W1', originalId: 'SRC-0001', name: 'SAMPLE shared road' as string | null, layer: 'roads', type: 'BT road', department: 'SAMPLE department' as string | null, status: 'In progress' as string | null, sourceStatus: 'Under progress' as string | null,
    villages: [1, 2, 3].map((number) => ({ id: `H${number}`, name: `SAMPLE village ${number}`, gp: 'SAMPLE GP', mandal: 'SAMPLE mandal', access: 'Connected', location: { latitude: 0.1 + number * 0.01, longitude: 0.1 } })),
    geometry: { type: 'LineString', coordinates: [[0.1, 0.11], [0.105, 0.12], [0.1, 0.13]] } as object | null, scope: 'SAMPLE scope: 4.2 km BT road with 6 culverts' as string | null,
    accepted: { stage: 'Base course', progressPercent: 55 as number | null, updatedAt: '2026-12-18T06:00:00Z', quantities: [{ item: 'Road length', done: 2.4, planned: 4.2, unit: 'km' }, { item: 'Culverts', done: 3, planned: 6, unit: null }] } as object | null,
    actionOwner: officer as object | null, contractor: { name: 'SAMPLE contractor', phone: null } as object | null,
    grant: { name: 'SAMPLE grant', reference: 'G-01', year: '2026-27' } as object | null, sanction: { reference: 'S-01', date: '2026-03-01', amount: '2000000.00' } as object | null, agreement: { reference: 'A-01', date: '2026-04-01', value: '1875000.50' } as object | null,
    dates: { start: '2026-04-10' as string | null, originalTarget: '2026-10-31' as string | null, completed: null, extensions: [{ id: 'x1', newTarget: '2027-01-31', approvedAt: '2026-10-20', approvedBy: 'SAMPLE EE', reference: 'EXT-1', reason: 'SAMPLE rain' }] },
    issues: [issue('B1', {}), issue('B0', { status: 'closed', isOverdue: false, daysOpen: null, canClose: false, closedAt: '2026-08-01T06:00:00Z', closedBy: 'SAMPLE DEE', closureProof: 'SAMPLE letter 12' })],
    handover: null as object | null,
    fieldNotes: { text: 'SAMPLE note line 1\nlength 4.2 km', extracted: [{ id: 'e1', label: 'Length', value: '4.2 km', isVerified: false, verifiedBy: null, verifiedAt: null }, { id: 'e2', label: 'Culverts', value: '6', isVerified: true, verifiedBy: 'SAMPLE AE', verifiedAt: '2026-05-01' }] } as object | null,
    actions: { canAddIssue: true, canRecordHandover: true, issueOwners: [{ id: 'o1', name: 'SAMPLE officer', role: 'DEE' }] },
  }
}
export const makeMoney = () => ({
  bills: [bill('1', '500000.00', [payment('a', '200000.25'), payment('b', '100000')]), bill('2', '300000.10', [payment('c', '300000.10')])],
  uncertifiedClaims: [{ id: 'c1', reference: 'CLAIM-9', date: '2026-12-10', amount: '77777.00', desk: 'SAMPLE AE desk' }],
})
const person = (id: string, role: string, extra: object) => ({ id, role, name: `SAMPLE ${id}`, phone: '+91 00000 00000', from: '2026-07-01', to: null, isCurrent: true, ...extra })
export const officers = [person('EA now', 'EA', {}), person('EA before', 'EA', { from: '2026-04-01', to: '2026-06-30', isCurrent: false }), person('AE', 'AE_AEE', {}), person('DEE', 'DEE', { phone: null })]
const report = (id: string, extra: object) => ({
  id, weekOf: '2026-12-14', reportedAt: '2026-12-17T06:00:00Z', engineer: 'SAMPLE EA', state: 'Accepted', stage: 'Base course', progressPercent: 55, note: 'SAMPLE report note', reviewedBy: 'SAMPLE AE', reviewedAt: '2026-12-18T06:00:00Z', reviewNote: null,
  comparisons: [{ id: `k${id}`, viewpoint: 'SAMPLE start point', result: 'visible_progress', decision: { decision: 'Accepted', decidedBy: 'SAMPLE AE', decidedAt: '2026-12-18T06:00:00Z', note: null } }], ...extra,
})
export const reports = [
  report('r1', {}),
  report('r2', { weekOf: '2026-12-21', reportedAt: '2026-12-24T06:00:00Z', state: 'Reported, awaiting review', progressPercent: 80, reviewedBy: null, reviewedAt: null, comparisons: [{ id: 'k2', viewpoint: 'SAMPLE start point', result: 'cannot_compare', decision: null }] }),
]
export const viewpoints = [{ id: 'v1', name: 'SAMPLE start point', photos: [{ id: 'p1', takenAt: '2026-12-17T06:00:00Z', reportState: 'Accepted' }] }, { id: 'v2', name: 'SAMPLE end point', photos: [] }]
export const listOf = (items: unknown[]) => ({ items, total: items.length, nextCursor: null })

/** Remembers what is saved, as the real server must. Call it after serveAtlas. */
export async function serveWork(page: Page, work = makeWork(), money = makeMoney()) {
  await page.route(/\/api\/v1\/(works|issues)\//, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    const body = route.request().postDataJSON() as Record<string, string> | null
    if (path === '/works/W1/issues' && body) work.issues.push(issue('B2', { reason: body.reason, dueDate: body.dueDate, daysOpen: 0, isOverdue: false }))
    else if (path === '/issues/B1/close' && body) Object.assign(work.issues[0] ?? {}, { status: 'closed', closureProof: body.closureProof, closedBy: 'SAMPLE officer', closedAt: '2026-12-31T06:00:00Z', canClose: false })
    else if (path === '/works/W1/handover' && body) { work.handover = { ...body, recordedBy: 'SAMPLE officer', recordedAt: '2026-12-31T06:00:00Z' }; work.status = 'Handed over' }
    else {
      const reply = { '/works/W1': work, '/works/W1/money': money, '/works/W1/officers': listOf(officers), '/works/W1/reports': listOf(reports), '/works/W1/viewpoints': listOf(viewpoints) }[path]
      return route.fulfill(reply ? { json: reply } : { status: 404, json: {} })
    }
    return route.fulfill({ json: {} })
  })
}
