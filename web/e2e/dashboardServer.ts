// A small invented API with a real Socket.IO connection, for dashboard.spec.ts only. Run by playwright.config.ts.
// Like the real server must, it uses ONE function for the count, the list and the export.
import { createServer } from 'node:http'
import { Server } from 'socket.io'

const STATUSES = ['Not started', 'In progress', 'Halted', 'Completed, handover pending', 'Handed over']
const NAMES = ['missing-reports', 'delayed-works', 'stalled-works', 'unpaid-bills', 'returned-reports', 'awaiting-handover']
const AREAS: Record<string, number[]> = { A: [0, 1, 2, 3, 4], B: [5, 6, 7, 8, 9, 10] }
const person = (name: string) => ({ name, phone: '+91 00000 00000' })
const works = Array.from({ length: 220 }, (_, index) => ({
  index, workId: `W${index}`, layer: index % 2 ? 'roads' : 'structures', name: index % 9 ? `SAMPLE work ${index}` : null, type: 'Sample type', villages: [`SAMPLE village ${index}`],
  mandals: index % 40 === 0 ? [index % 11, index % 11 === 10 ? 9 : index % 11 === 4 ? 3 : index % 11 + 1] : [index % 11], // a few works serve two mandals of one area
  status: STATUSES[index % 5] ?? null, sourceStatus: null, department: `d${index % 3}`,
}))
type Work = (typeof works)[number]
const accepted = new Map<string, Set<string>>() // for each test run: the missed visits that now have an accepted report

function rowsOf(name: string, area: string, run: string, ask: URLSearchParams) {
  const mine = works.filter((work) => work.mandals.some((mandal) => AREAS[area]?.includes(mandal))
    && (!ask.get('mandal') || work.mandals.includes(Number(ask.get('mandal')?.slice(1)))) && (!ask.get('department') || work.department === ask.get('department'))
    && (!ask.get('status') || work.status === ask.get('status')) && (!ask.get('workStatus') || (work.status ?? 'none') === ask.get('workStatus')))
  const row = ({ index, mandals, department: _department, ...work }: Work, id: string, extra: object = {}) => ({
    ...work, id, mandal: mandals.map((mandal) => `SAMPLE mandal ${mandal}`).join(', '), reason: `SAMPLE reason ${name}`, owner: person('SAMPLE owner'), daysOverdue: index % 60, nextAction: 'SAMPLE next action', ...extra,
  })
  const every = (step: number, keep: (work: Work) => boolean) => mine.filter((work) => work.index % step === 0 && keep(work))
  const isDone = ({ status }: Work) => status === STATUSES[3] || status === STATUSES[4]
  const rows = name === 'works' ? mine.map((work) => row(work, work.workId))
    : name === 'missing-reports' ? every(4, (work) => !isDone(work)).flatMap((work) => ['2026-12-10', '2026-12-17'].map((from, week) => row(work, `${work.workId}-${from}`, {
      week: { from, to: week ? '2026-12-23' : '2026-12-16' }, owner: person(week ? 'SAMPLE EA new' : 'SAMPLE EA earlier'), assignedNow: person('SAMPLE EA new'), daysOverdue: 14 - week * 7,
    }))).filter(({ id }) => !accepted.get(run)?.has(id))
      : name === 'delayed-works' ? every(3, (work) => !isDone(work)).map((work) => row(work, work.workId))
        : name === 'stalled-works' ? every(7, (work) => !isDone(work)).map((work) => row(work, work.workId))
          : name === 'unpaid-bills' ? every(5, () => true).flatMap((work) => ['1', '2'].map((number) => row(work, `${work.workId}-${number}`, { bill: { number, pending: '199999.75' } })))
            : name === 'returned-reports' ? every(11, () => true).map((work) => row(work, work.workId))
              : mine.filter(({ status }) => status === STATUSES[3]).map((work) => row(work, work.workId))
  return rows.sort((a, b) => b.daysOverdue - a.daysOverdue || a.id.localeCompare(b.id))
}

function figures(area: string, run: string, ask: URLSearchParams) {
  const count = (name: string, extra: Record<string, string> = {}) => rowsOf(name, area, run, new URLSearchParams({ ...Object.fromEntries(ask), ...extra })).length
  const mandals = (AREAS[area] ?? []).filter((mandal) => !ask.get('mandal') || ask.get('mandal') === `m${mandal}`)
  return {
    totalWorks: count('works'), statuses: STATUSES.map((status) => ({ status, count: count('works', { workStatus: status }) })),
    queues: NAMES.map((name) => { const [first] = rowsOf(name, area, run, ask); return { name, count: count(name), oldestDays: first?.daysOverdue ?? null, oldestOwner: first?.owner.name ?? null, rule: 'SAMPLE rule' } }),
    mandals: mandals.map((mandal) => ({ value: `m${mandal}`, label: `SAMPLE mandal ${mandal}`, works: count('works', { mandal: `m${mandal}` }), queues: Object.fromEntries(NAMES.map((name) => [name, count(name, { mandal: `m${mandal}` })])) })),
  }
}

const cookies = (header = '') => { const all = new Map(header.split('; ').map((part) => part.split('=') as [string, string])); return { area: all.get('area') ?? '', run: all.get('run') ?? '' } }
const server = createServer((request, response) => {
  const { pathname, searchParams: ask } = new URL(request.url ?? '/', 'http://x')
  const send = (body: unknown, status = 200) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
  if (pathname === '/ready') return send({})
  const { area, run } = cookies(request.headers.cookie)
  if (!AREAS[area]) return send({}, 401)
  const path = pathname.replace('/api/v1', '')
  if (path === '/me') return send({ id: area, name: `SAMPLE officer ${area}`, role: 'AE_AEE', jurisdiction: { name: `SAMPLE area ${area}` } })
  if (path === '/config') return send({ releaseVersion: 'sample-1', cutOffDate: '2026-12-31', reportingWeek: { from: '2026-12-31', to: '2027-01-06' } })
  if (path === '/filters') return send({ mandal: (AREAS[area] ?? []).map((mandal) => ({ value: `m${mandal}`, label: `SAMPLE mandal ${mandal}` })), department: ['d0', 'd1', 'd2'].map((value) => ({ value, label: `SAMPLE ${value}` })) })
  if (path === '/dashboard/queues') return send(figures(area, run, ask))
  if (path.startsWith('/dashboard/queues/')) {
    const rows = rowsOf(path.slice('/dashboard/queues/'.length), area, run, ask)
    const start = Number(ask.get('cursor') ?? 0)
    return send({ items: rows.slice(start, start + 25), total: rows.length, nextCursor: start + 25 < rows.length ? String(start + 25) : null })
  }
  if (path === '/exports/records') {
    const rows = rowsOf(ask.get('queue') ?? '', area, run, ask)
    return response.writeHead(200, { 'Content-Type': 'text/csv', 'X-Total-Count': String(rows.length) }).end(['id', ...rows.map(({ id }) => id)].join('\n'))
  }
  const [, visit] = /^\/reviews\/(.+)\/decision$/.exec(path) ?? []
  if (visit && request.method === 'POST') {
    accepted.set(run, (accepted.get(run) ?? new Set()).add(visit))
    io.to(`${run}:${area}`).emit('report:accepted')
    return send({})
  }
  return send({}, 404)
})
const io = new Server(server)
io.use((socket, next) => next(AREAS[cookies(socket.handshake.headers.cookie).area] ? undefined : new Error('Sign in first')))
io.on('connection', (socket) => { const { area, run } = cookies(socket.handshake.headers.cookie); void socket.join(`${run}:${area}`) })
server.listen(5197)
