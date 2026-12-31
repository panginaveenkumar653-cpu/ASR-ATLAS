import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import express from 'express'
import { readUser } from './db.js'

const COOKIE = 'atlas_session'
const SESSION_MS = 12 * 60 * 60 * 1000
const WINDOW_MS = 15 * 60 * 1000
const MAX_PER_USERNAME = 5
const MAX_PER_ADDRESS = 50
// Compared when the username is unknown, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 12)

const hashToken = (token) => createHash('sha256').update(token).digest('hex')

function readToken(request) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=')
    if (name === COOKIE && value) return value
  }
  return null
}

// Counts sign-in attempts in memory. A restart clears the counts.
function createLimiter() {
  const attempts = new Map()
  return {
    take(key, max) {
      const now = Date.now()
      for (const [other, entry] of attempts) if (entry.until <= now) attempts.delete(other)
      const entry = attempts.get(key) ?? { count: 0, until: now + WINDOW_MS }
      if (entry.count >= max) return false
      entry.count += 1
      attempts.set(key, entry)
      return true
    },
    clear: (key) => attempts.delete(key),
  }
}

export function createApp(db, { secureCookie = process.env.NODE_ENV === 'production' } = {}) {
  const app = express()
  const api = express.Router()
  const limiter = createLimiter()
  const cookieOptions = { httpOnly: true, sameSite: 'lax', path: '/', secure: secureCookie }
  const endSession = (token) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))

  app.disable('x-powered-by')
  app.disable('etag')
  app.use('/api/v1', api)

  api.use((request, response, next) => {
    response.set('Cache-Control', 'no-store')
    // Other websites cannot send this header, so they cannot forge a change.
    const changes = !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
    if (changes && request.get('X-ASR-Atlas') !== '1') return response.status(403).json({})
    next()
  })
  api.use(express.json({ limit: '100kb' }))

  api.post('/session', async (request, response) => {
    const { username, password } = request.body ?? {}
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password || username.length > 200) {
      return response.status(400).json({})
    }
    const userKey = `user:${username.trim().toLowerCase()}`
    // Counted before the slow check, so parallel guesses cannot slip through.
    if (!limiter.take(`address:${request.ip}`, MAX_PER_ADDRESS) || !limiter.take(userKey, MAX_PER_USERNAME)) {
      return response.status(429).json({})
    }
    const row = db.prepare('SELECT user_id, password_hash FROM users WHERE username = ?').get(username.trim())
    const correct = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH)
    if (!row || !correct) return response.status(401).json({})

    limiter.clear(userKey)
    const oldToken = readToken(request)
    if (oldToken) endSession(oldToken)
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
    const token = randomBytes(32).toString('base64url')
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashToken(token), row.user_id, Date.now() + SESSION_MS)
    response.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_MS }).json(readUser(db, row.user_id))
  })

  // Everything below needs a valid session.
  api.use((request, response, next) => {
    const token = readToken(request)
    const session = token && db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?').get(hashToken(token), Date.now())
    if (!session) return response.status(401).json({})
    request.token = token
    request.user = readUser(db, session.user_id)
    next()
  })

  api.get('/session', (request, response) => response.json(request.user))
  api.delete('/session', (request, response) => {
    endSession(request.token)
    response.clearCookie(COOKIE, cookieOptions).status(204).end()
  })

  // Not built yet. The website then says "Data not available" and shows no figures.
  app.use((_request, response) => response.status(404).json({}))

  app.use((error, _request, response, _next) => {
    const status = error.status >= 400 && error.status < 500 ? error.status : 500
    if (status === 500) console.error(error)
    response.status(status).json({})
  })
  return app
}
