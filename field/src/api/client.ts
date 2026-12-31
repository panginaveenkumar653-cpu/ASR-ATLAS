// The only file that calls fetch.
import { z } from 'zod'
import { isSafeLink } from '../lib/env'
import { payloadSchema, type ReportPayload } from '../report/form'
import type { PhotoRecord } from '../capture/model'
import { noteReplySchema, type NoteRecord, type NoteReply } from '../voice/model'
import { AppError, isKind, kindFromStatus } from './errors'

export const tokensSchema = z.object({ accessToken: z.string().min(1), refreshToken: z.string().min(1) })
export type Tokens = z.infer<typeof tokensSchema>

/** Holds the tokens of ONE signed-in session. After logout it holds nothing, so late replies cannot use or save any. */
export interface TokenKeeper {
  get: () => Tokens | null
  /** Resolves when the new tokens are in secure storage. */
  save: (tokens: Tokens) => Promise<void>
  /** The server no longer accepts them. Only the tokens go. Works and reports stay. */
  expire: () => Promise<void>
}
/** Bytes that are sent as they are, such as a photo in a form. */
export interface Raw { type: string; bytes: Uint8Array<ArrayBuffer> }
interface Send { method?: 'GET' | 'POST'; body?: unknown; raw?: Raw; accessToken?: string | undefined; timeoutMs?: number }

async function send(url: string, { method = 'GET', body, raw, accessToken, timeoutMs = 20_000 }: Send = {}): Promise<Response> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method, credentials: 'omit', signal: stop.signal,
      headers: { Accept: 'application/json', ...(accessToken && { Authorization: `Bearer ${accessToken}` }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(raw && { 'Content-Type': raw.type }) },
      ...(body !== undefined && { body: JSON.stringify(body) }), ...(raw && { body: raw.bytes }),
    })
    if (!response.ok) throw new AppError(kindFromStatus(response.status), response.status, await reasonOf(response))
    return response
  } catch (error) {
    throw error instanceof AppError ? error : new AppError('unreachable')
  } finally {
    clearTimeout(timer)
  }
}
const errorSchema = z.object({ message: z.string().trim().min(1).max(500) })
const reasonOf = async (response: Response) => errorSchema.safeParse(await response.json().catch(() => null)).data?.message ?? null
async function read<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const result = schema.safeParse(await response.json().catch(() => undefined))
  if (!result.success) throw new AppError('badReply', response.status)
  return result.data
}

// ---- Calls without a session

export const login = async (baseUrl: string, username: string, password: string): Promise<Tokens> =>
  read(await send(`${baseUrl}/auth/login`, { method: 'POST', body: { username, password, client: 'field' } }), tokensSchema)
export const getAs = async <T>(baseUrl: string, path: string, { accessToken }: Tokens, schema: z.ZodType<T>): Promise<T> => read(await send(baseUrl + path, { accessToken }), schema)
/** Best effort: without a signal the tokens are only deleted from the phone. */
export async function logout(baseUrl: string, { accessToken, refreshToken }: Tokens): Promise<void> {
  await send(`${baseUrl}/auth/logout`, { method: 'POST', accessToken, body: { client: 'field', refreshToken }, timeoutMs: 5_000 }).catch(() => {})
}

// ---- Calls of a signed-in session

const idSchema = z.object({ id: z.string().min(1) })
/** multipart/form-data with one file, made in memory. So the photo or voice note is never written to an open file on its way out. */
function formWithFile(fields: Record<string, string>, file: { name: string; type: string; bytes: Uint8Array }, unique: string): Raw {
  const boundary = `atlas-${unique}`
  const head = Object.entries(fields).map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('')
    + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`
  const [start, end] = [head, `\r\n--${boundary}--\r\n`].map((part) => new TextEncoder().encode(part)) as [Uint8Array, Uint8Array]
  const bytes = new Uint8Array(start.length + file.bytes.length + end.length)
  bytes.set(start)
  bytes.set(file.bytes, start.length)
  bytes.set(end, start.length + file.bytes.length)
  return { type: `multipart/form-data; boundary=${boundary}`, bytes }
}

export type Client = ReturnType<typeof createClient>
export function createClient(baseUrl: string, tokens: TokenKeeper) {
  let refreshing: Promise<void> | null = null

  // Each refresh token works once, so requests that fail together share one refresh.
  function refresh(): Promise<void> {
    refreshing ??= (async () => {
      const used = tokens.get()
      if (!used) throw new AppError('signedOut')
      try {
        const next = await read(await send(`${baseUrl}/auth/refresh`, { method: 'POST', body: { client: 'field', refreshToken: used.refreshToken } }), tokensSchema)
        await tokens.save(next) // before anything else: the old one is already used up
      } catch (error) {
        // Only a clear refusal ends the session. No signal, or a server that is down, does not.
        if (isKind(error, 'signedOut') || isKind(error, 'forbidden') || isKind(error, 'invalid')) { await tokens.expire(); throw new AppError('signedOut', 401) }
        throw error
      }
    })().finally(() => { refreshing = null })
    return refreshing
  }

  async function request<T>(path: string, schema: z.ZodType<T>, options: Pick<Send, 'method' | 'body' | 'raw' | 'timeoutMs'> = {}): Promise<T> {
    if (refreshing) await refreshing
    const used = tokens.get()
    if (!used) throw new AppError('signedOut')
    try {
      return await read(await send(baseUrl + path, { ...options, accessToken: used.accessToken }), schema)
    } catch (error) {
      if (!isKind(error, 'signedOut')) throw error
    }
    if (tokens.get()?.accessToken === used.accessToken) await refresh() // else another request has renewed it already
    const renewed = tokens.get()
    if (!renewed) throw new AppError('signedOut')
    return read(await send(baseUrl + path, { ...options, accessToken: renewed.accessToken }), schema)
  }

  return {
    request,
    /** Resolves with the ID of the photo at the server. The same photo sent again gives the same ID. */
    async sendPhoto(record: PhotoRecord, bytes: Uint8Array): Promise<string> {
      const raw = formWithFile({ purpose: 'report', record: JSON.stringify(record) }, { name: `${record.clientPhotoUuid}.jpg`, type: 'image/jpeg', bytes }, record.clientPhotoUuid)
      return (await request('/field/photos', idSchema, { method: 'POST', raw, timeoutMs: 120_000 })).id
    },
    sendReport: async (payload: ReportPayload): Promise<string> => (await request('/field/reports', idSchema, { method: 'POST', body: payloadSchema.parse(payload), timeoutMs: 30_000 })).id,
    /** The server keeps the key of the speech service and asks it for the text. The same note sent again gives the same ID. */
    async sendNote(record: NoteRecord, bytes: Uint8Array): Promise<NoteReply> {
      const raw = formWithFile({ record: JSON.stringify(record) }, { name: `${record.clientNoteUuid}.m4a`, type: record.mimeType, bytes }, record.clientNoteUuid)
      return request('/field/voice-notes', noteReplySchema, { method: 'POST', raw, timeoutMs: 60_000 })
    },
    getNote: (serverId: string): Promise<NoteReply> => request(`/field/voice-notes/${encodeURIComponent(serverId)}`, noteReplySchema),
    /** A signed photo link points at file storage, so our token must not go with it. */
    async getPhoto(photoId: string): Promise<Uint8Array> {
      const { url } = await request(`/photos/${encodeURIComponent(photoId)}/url`, z.object({ url: z.string().refine(isSafeLink) }))
      const response = await send(url, { timeoutMs: 60_000 })
      const bytes = new Uint8Array(await response.arrayBuffer().catch(() => { throw new AppError('unreachable') }))
      if (bytes.length === 0) throw new AppError('badReply')
      return bytes
    },
  }
}
