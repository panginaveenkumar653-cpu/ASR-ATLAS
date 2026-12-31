// The only file that calls fetch. Every request gets the same error handling.
import { ApiError, kindFromStatus } from './errors.js'

const BASE = '/api/v1'
const TIMEOUT_MS = 20000

// AuthProvider sets this. A 401 from any request ends the session on screen.
let onSignedOut = () => {}
export const setSignedOutHandler = (handler) => { onSignedOut = handler }

async function send(path, { method = 'GET', body, signal, timeoutMs = TIMEOUT_MS, isSessionCall = false } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs)
  let response
  try {
    response = await fetch(BASE + path, {
      method,
      cache: 'no-store', // never keep one user's data for the next
      headers: {
        Accept: 'application/json',
        ...(body && { 'Content-Type': 'application/json' }),
        // Other websites cannot send this header, so the server can reject forged writes.
        ...(method !== 'GET' && { 'X-ASR-Atlas': '1' }),
      },
      body: body && JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch {
    throw new ApiError('unreachable')
  }

  if (response.status === 401 && !isSessionCall && !signal?.aborted) onSignedOut()
  if (!response.ok) throw new ApiError(kindFromStatus(response.status), response.status)
  return response
}

async function request(path, options = {}) {
  const response = await send(path, options)
  let data
  try {
    data = await response.json()
  } catch {
    throw new ApiError('bad-response', response.status)
  }
  if (options.check && !options.check(data)) throw new ApiError('bad-response', response.status)
  return data
}

export const apiGet = (path, options) => request(path, options)
export const apiPost = (path, body, check) => request(path, { method: 'POST', body, check })

// Session calls handle their own 401: a wrong password is not an expired session.
export const getSession = (check) => request('/session', { check, isSessionCall: true })
export const createSession = (body, check) => request('/session', { method: 'POST', body, check, isSessionCall: true })
export const deleteSession = () => send('/session', { method: 'DELETE', isSessionCall: true })

// Downloads an export. The server states how many records are in the file.
export async function apiDownload(path) {
  const response = await send(path, { timeoutMs: 60000 })
  const total = response.headers.get('X-Total-Count')
  if (!/^\d+$/.test(total ?? '')) throw new ApiError('bad-response', response.status)
  try {
    return { blob: await response.blob(), total: Number(total) }
  } catch {
    throw new ApiError('unreachable')
  }
}
