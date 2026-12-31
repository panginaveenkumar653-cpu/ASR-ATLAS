import { z } from 'zod'

export type ErrorKind =
  | 'offline' | 'unreachable' | 'signedOut' | 'forbidden' | 'notFound' | 'conflict' | 'invalid' | 'tooMany' | 'server' | 'badReply'

export const errorBodySchema = z.object({
  code: z.string().nullish(),
  message: z.string().nullish(),
  requestId: z.string().nullish(),
})
type ErrorBody = z.infer<typeof errorBodySchema>

export class ApiError extends Error {
  readonly kind: ErrorKind
  readonly status: number | null
  readonly code: string | null
  readonly serverMessage: string | null
  readonly requestId: string | null

  constructor(kind: ErrorKind, status: number | null = null, body: ErrorBody = {}) {
    super(kind)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.code = body.code ?? null
    this.serverMessage = body.message ?? null
    this.requestId = body.requestId ?? null
  }
}

export function kindFromStatus(status: number): ErrorKind {
  switch (status) {
    case 400: case 422: return 'invalid'
    case 401: return 'signedOut'
    case 403: return 'forbidden'
    case 404: return 'notFound'
    case 409: return 'conflict'
    case 429: return 'tooMany'
    case 502: case 503: case 504: return 'unreachable'
    default: return 'server'
  }
}

const WORDS: Record<ErrorKind, readonly [title: string, message: string]> = {
  offline: ['No internet connection', 'Check your connection, then retry.'],
  unreachable: ['Cannot reach the server', 'It may be off or busy. Retry in a moment.'],
  signedOut: ['Sign-in needed', 'Sign in to see this information.'],
  forbidden: ['You do not have access to this record', 'Your role or area does not include it. Ask the district office if you need it.'],
  notFound: ['Not found', 'This record does not exist, or the server does not provide it yet.'],
  conflict: ['This record has changed', 'Someone else changed it first. Reload it and check again.'],
  invalid: ['Details not accepted', 'Check the details and try again.'],
  tooMany: ['Too many attempts', 'Wait a few minutes, then try again.'],
  server: ['The server had a problem', 'Retry in a moment.'],
  badReply: ['Unexpected reply from the server', 'The reply was not in the agreed format, so it is not shown.'],
}

// Turns any failure into words. The server's own message is used where it can help the user fix something.
export function describeError(error: unknown): { title: string; message: string; requestId: string | null } {
  if (!(error instanceof ApiError)) return { title: 'Something went wrong', message: 'Reload the page and try again.', requestId: null }
  const [title, message] = WORDS[error.kind]
  const useServerMessage = (error.kind === 'invalid' || error.kind === 'conflict') && error.serverMessage
  return { title, message: useServerMessage || message, requestId: error.requestId }
}
