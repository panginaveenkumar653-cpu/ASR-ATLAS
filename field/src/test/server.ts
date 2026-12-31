// An invented API with refresh tokens that work once, as the real one must. All places are near 0,0, in the sea.
import { phone } from './phone'

export const makeWork = (id: string, extra: object = {}) => ({
  id, layer: 'structures', name: `SAMPLE ${id}`, type: 'School', villages: ['SAMPLE village'], mandal: 'SAMPLE mandal', status: 'In progress', sourceStatus: 'Under progress', lastVisitAt: '2026-12-20T06:00:00Z',
  dueDate: '2099-01-01' as string | null, returned: null as object | null, lastAccepted: null as object | null, stages: [] as string[], quantityItems: [] as object[], geometry: { type: 'Point', coordinates: [0.1, 0.11] } as object | null,
  viewpoints: [{ id: `v-${id}`, name: 'Front', lastPhoto: { id: `p-${id}`, takenAt: '2026-12-20T06:00:00Z' } as object | null }], ...extra,
})
const people: Record<string, { id: string; name: string }> = { ravi: { id: 'u1', name: 'SAMPLE one' }, sita: { id: 'u2', name: 'SAMPLE two' } }

export function makeServer() {
  let count = 0
  const access = new Map<string, string>() // token -> user ID
  const refresh = new Map<string, string>()
  const give = (userId: string) => { count += 1; access.set(`a${count}`, userId); refresh.set(`r${count}`, userId); return { accessToken: `a${count}`, refreshToken: `r${count}` } }
  const server = {
    rounds: { u1: [makeWork('W1'), makeWork('W2')], u2: [makeWork('W9')] } as Record<string, ReturnType<typeof makeWork>[]>,
    config: { gpsLimits: { buildingMetres: 100, roadMetres: 50, weakAccuracyMetres: 30 } } as object | null,
    /** What the server holds, by the UUID from the phone. */
    photos: new Map<string, { id: string; bytes: Uint8Array }>(),
    reports: new Map<string, { id: string; body: Record<string, unknown>; userId: string }>(),
    /** Voice notes by their UUID. `speech`: what the pretend speech service does; null: this server has none. */
    notes: new Map<string, { id: string; record: Record<string, unknown>; bytes: Uint8Array }>(),
    speech: { state: 'ready', text: 'SAMPLE voice text' } as { state: string; text?: string } | null,
    /** `lost`: it is saved, but the answer never arrives. */
    onSend: null as ((path: string) => 'lost' | Response | null | Promise<'lost' | Response | null>) | null,
    asked: [] as { path: string; body: unknown; token: string | null }[],
    brokenPhotos: new Set<string>(),
    pageSize: 25,
    isDown: false,
    isRefreshDown: false,
    expireAccess: () => access.clear(),
    endSessions: () => { access.clear(); refresh.clear() },
    liveRefreshTokens: () => [...refresh.keys()],
    fetch: async (address: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array } = {}) => {
      if (!phone.network.isConnected) throw new TypeError('Network request failed')
      const path = address.replace(/^https:\/\/[^/]+(\/api\/v1)?/, '')
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, string> : null
      const token = init.headers?.Authorization?.replace('Bearer ', '') ?? null
      server.asked.push({ path, body, token })
      const json = (reply: unknown, status = 200) => new Response(JSON.stringify(reply), { status })
      if (server.isDown) return json({}, 503)
      const signed = /^\/signed\/(.+)$/.exec(path)
      if (signed?.[1]) return server.brokenPhotos.has(signed[1]) ? json({}, 500) : new Response(new Uint8Array([0xff, 0xd8, 0xff, 7]))
      if (path === '/auth/login') { const person = people[body?.username ?? '']; return person && body?.password === 'right' && body.client === 'field' ? json(give(person.id)) : json({}, 401) }
      if (path === '/auth/refresh') {
        if (server.isRefreshDown) return json({}, 503)
        const userId = refresh.get(body?.refreshToken ?? '')
        if (!userId || body?.client !== 'field') return json({}, 401)
        refresh.delete(body.refreshToken ?? '')
        return json(give(userId))
      }
      if (path === '/auth/logout') { refresh.delete(body?.refreshToken ?? ''); return json({}) }
      const userId = access.get(token ?? '')
      if (!userId) return json({}, 401)
      if (path === '/me') return json({ ...Object.values(people).find(({ id }) => id === userId), role: 'EA', jurisdiction: { name: 'SAMPLE area' } })
      if (path.startsWith('/field/my-round')) {
        const start = Number(/cursor=(\d+)/.exec(path)?.[1] ?? 0)
        const all = server.rounds[userId] ?? []
        const next = start + server.pageSize
        return json({ items: all.slice(start, next), total: all.length, nextCursor: next < all.length ? String(next) : null })
      }
      if (path === '/config') return server.config ? json(server.config) : json({}, 404)
      if (path === '/field/photos' || path === '/field/reports') {
        const fault = await server.onSend?.(path) ?? null
        if (fault instanceof Response) return fault
        let id: string
        if (path === '/field/photos') {
          const { record, bytes, purpose } = readForm(init.body as Uint8Array, init.headers?.['Content-Type'] ?? '')
          if (purpose !== 'report') throw new Error('The form has no purpose')
          id = server.photos.get(record.clientPhotoUuid)?.id ?? `photo-${server.photos.size + 1}`
          server.photos.set(record.clientPhotoUuid, { id, bytes })
        } else {
          const report = body as unknown as { clientReportUuid: string; clientPhotoUuids: string[] }
          if (!report.clientPhotoUuids.every((uuid) => server.photos.has(uuid))) return json({ message: 'SAMPLE photo missing' }, 422)
          id = server.reports.get(report.clientReportUuid)?.id ?? `report-${server.reports.size + 1}`
          server.reports.set(report.clientReportUuid, { id, body: body ?? {}, userId })
        }
        if (fault === 'lost') throw new TypeError('Network request failed')
        return json({ id })
      }
      if (path.startsWith('/field/voice-notes')) {
        if (!server.speech) return json({}, 404)
        const fault = await server.onSend?.(path) ?? null
        if (fault instanceof Response) return fault
        if (init.method !== 'POST') return json({ id: path.split('/').at(-1), ...server.speech })
        const { record, bytes } = readForm(init.body as Uint8Array, init.headers?.['Content-Type'] ?? '')
        const id = server.notes.get(record.clientNoteUuid ?? '')?.id ?? `note-${server.notes.size + 1}`
        server.notes.set(record.clientNoteUuid ?? '', { id, record, bytes })
        if (fault === 'lost') throw new TypeError('Network request failed')
        return json({ id, ...server.speech })
      }
      const photo = /^\/photos\/([^/]+)\/url$/.exec(path)
      return photo ? json({ url: `https://files.invalid/signed/${photo[1]}` }) : json({}, 404)
    },
  }
  return server
}

/** Reads the form as a server would: by its boundary, byte by byte. */
function readForm(body: Uint8Array, type: string) {
  const text = Buffer.from(body).toString('latin1')
  const parts = text.split(`--${/boundary=(.+)$/.exec(type)?.[1]}`).slice(1, -1).map((part) => { const at = part.indexOf('\r\n\r\n'); return { name: /name="([^"]+)"/.exec(part.slice(0, at))?.[1], value: part.slice(at + 4, -2) } })
  const get = (name: string) => parts.find((part) => part.name === name)?.value ?? ''
  if (!get('record')) throw new Error('The form has no record')
  return { purpose: get('purpose'), record: JSON.parse(Buffer.from(get('record'), 'latin1').toString('utf8')) as { clientPhotoUuid: string; clientNoteUuid?: string }, bytes: new Uint8Array(Buffer.from(get('file'), 'latin1')) }
}
