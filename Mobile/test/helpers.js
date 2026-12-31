// Test tools: real SQLite files (without encryption) and a real local server. Samples are made up.
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

export function openDatabase(file) {
  const db = new DatabaseSync(file)
  return {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, values) => db.prepare(sql).run(...values),
    getFirstAsync: async (sql, values) => db.prepare(sql).get(...values) ?? null,
    getAllAsync: async (sql, values) => db.prepare(sql).all(...values),
    close: () => db.close(),
  }
}
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

// Follows docs/API_CONTRACT_PHASE5.md: one row per report ID, whatever arrives.
export async function startServer({ port = 0, reports = new Map() } = {}) {
  const state = { reports, requests: [], loseReplies: 0, answer: null, works: { works: [] } }
  const server = createServer(async (request, response) => {
    const parts = []
    for await (const part of request) parts.push(part)
    const body = Buffer.concat(parts)
    state.requests.push({ method: request.method, url: request.url, headers: request.headers })
    const reply = (status, data) => {
      if (state.loseReplies > 0) { state.loseReplies -= 1; request.socket.destroy(); return }
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(data instanceof Uint8Array ? data : JSON.stringify(data))
    }
    const special = state.answer?.(request, body)
    if (special) return reply(...special)
    const [, id, photo] = /^\/api\/mobile\/reports\/([\w-]+)(\/photo)?$/.exec(request.url) ?? []
    if (request.url === '/api/mobile/works') return reply(200, state.works)
    if (request.url.startsWith('/file/')) return reply(200, new Uint8Array([1, 2, 3, 4]))
    if (!id) return reply(404, {})
    if (!photo) {
      if (!reports.has(id)) reports.set(id, { payload: JSON.parse(body), photo: null })
    } else if (sha256(body) === request.headers['x-photo-sha256']) reports.get(id).photo = body
    else return reply(422, {})
    const held = reports.get(id).photo
    reply(200, { reportId: id, photoSha256: held ? sha256(held) : null })
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const used = server.address().port
  return { state, port: used, url: `http://127.0.0.1:${used}/api`, stop: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }) }
}
