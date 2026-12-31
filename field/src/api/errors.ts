import { t } from '../strings'

export type ErrorKind = 'unreachable' | 'signedOut' | 'forbidden' | 'notFound' | 'invalid' | 'conflict' | 'tooMany' | 'server' | 'badReply' | 'noEncryption' | 'locked' | 'duplicate' | 'storageFull'

export class AppError extends Error {
  constructor(readonly kind: ErrorKind, readonly status: number | null = null, /** What the server wrote, for the engineer. */ readonly reason: string | null = null) {
    super(kind)
    this.name = 'AppError'
  }
}
export function kindFromStatus(status: number): ErrorKind {
  switch (status) {
    case 408: return 'unreachable'
    case 401: return 'signedOut'
    case 403: return 'forbidden'
    case 404: return 'notFound'
    case 409: return 'conflict'
    case 429: return 'tooMany'
    case 502: case 503: case 504: return 'unreachable'
    default: return status < 500 ? 'invalid' : 'server'
  }
}
export const describeError = (error: unknown): string => (error instanceof AppError ? t.errors[error.kind] : t.errors.unknown)
export const isKind = (error: unknown, kind: ErrorKind) => error instanceof AppError && error.kind === kind
