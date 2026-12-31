// The only file that calls fetch.
import type { z } from 'zod'
import { env } from '../lib/env'
import { ApiError, errorBodySchema, kindFromStatus } from './errors'

const TIMEOUT_MS = 20_000

interface SendOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
}
interface RequestOptions<T> extends SendOptions {
  schema: z.ZodType<T>
}

// Kept in memory only. The session itself is in httpOnly cookies that this code cannot read.
let csrfToken: string | null = null
let refreshing: Promise<void> | null = null
let refreshCount = 0
let sessionNumber = 0
let onSignedOut: () => void = () => {}

export const setSignedOutHandler = (handler: () => void) => { onSignedOut = handler }

// Called at sign-in and sign-out. Late replies from the earlier session are then ignored.
export const startNewSession = () => { sessionNumber += 1 }

async function fetchOnce(path: string, { method = 'GET', body, signal, timeoutMs = TIMEOUT_MS }: SendOptions): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs)
  const headers = new Headers({ Accept: 'application/json' })
  const isForm = body instanceof FormData // the browser then sets the type itself
  if (body !== undefined && !isForm) headers.set('Content-Type', 'application/json')
  if (method !== 'GET' && csrfToken) headers.set('X-CSRF-Token', csrfToken)
  try {
    const response = await fetch(env.apiUrl + path, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(body !== undefined && { body: isForm ? body : JSON.stringify(body) }),
    })
    csrfToken = response.headers.get('X-CSRF-Token') ?? csrfToken
    return response
  } catch (error) {
    if (signal?.aborted) throw error // the page no longer needs it
    throw new ApiError(navigator.onLine ? 'unreachable' : 'offline')
  }
}

async function toError(response: Response): Promise<ApiError> {
  const body = errorBodySchema.safeParse(await response.json().catch(() => null))
  return new ApiError(kindFromStatus(response.status), response.status, body.success ? body.data : {})
}

// Many requests may get a 401 together. They all wait for one refresh.
function refreshSession(): Promise<void> {
  refreshing ??= (async () => {
    const response = await fetchOnce('/auth/refresh', { method: 'POST' })
    if (!response.ok) throw await toError(response)
    refreshCount += 1
  })().finally(() => { refreshing = null })
  return refreshing
}

// Only these mean "the session is over". A server that is down does not sign anyone out.
const isSessionOver = (error: unknown) => error instanceof ApiError && ['signedOut', 'forbidden', 'invalid'].includes(error.kind)

async function send(path: string, options: SendOptions): Promise<Response> {
  const session = sessionNumber
  const refreshesBefore = refreshCount
  let response = await fetchOnce(path, options)

  if (response.status === 401) {
    const endSession = () => {
      if (session === sessionNumber) onSignedOut()
      return new ApiError('signedOut', 401)
    }
    if (session !== sessionNumber) throw endSession()
    try {
      if (refreshCount === refreshesBefore) await refreshSession()
    } catch (error) {
      throw isSessionOver(error) ? endSession() : error
    }
    response = await fetchOnce(path, options) // once only
    if (response.status === 401) throw endSession()
  }
  if (!response.ok) throw await toError(response)
  return response
}

// Every reply is checked against its Zod schema before the app may use it.
export async function request<T>(path: string, { schema, ...options }: RequestOptions<T>): Promise<T> {
  const response = await send(path, options)
  const reply: unknown = await response.json().catch(() => undefined)
  const result = schema.safeParse(reply)
  if (!result.success) {
    // Field names only, never values: they may hold personal data.
    if (import.meta.env.DEV) console.error(`${path} does not match its schema:`, result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`))
    throw new ApiError('badReply', response.status)
  }
  return result.data
}

/** Gets a file. The server says in X-Total-Count how many records it holds. */
export async function download(path: string): Promise<{ blob: Blob; total: number }> {
  const response = await send(path, { timeoutMs: 60_000 })
  const total = response.headers.get('X-Total-Count') ?? ''
  if (!/^\d+$/.test(total)) throw new ApiError('badReply', response.status)
  try {
    return { blob: await response.blob(), total: Number(total) }
  } catch {
    throw new ApiError('unreachable')
  }
}

// Sign-in and sign-out handle their own 401: a wrong password is not an expired session.
export async function signInRequest(username: string, password: string): Promise<void> {
  const response = await fetchOnce('/auth/login', { method: 'POST', body: { username, password } })
  if (!response.ok) throw await toError(response)
}

export async function signOutRequest(): Promise<void> {
  await refreshing?.catch(() => {}) // a refresh that finishes later could open the session again
  const response = await fetchOnce('/auth/logout', { method: 'POST' })
  if (!response.ok && response.status !== 401) throw await toError(response)
  csrfToken = null
}
