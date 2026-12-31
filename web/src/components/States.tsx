import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError, describeError } from '../api/errors'

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { title, message, requestId } = describeError(error)
  const isForbidden = error instanceof ApiError && error.kind === 'forbidden'
  return (
    <div role="alert" className="rounded border border-halted p-4">
      <h2>{title}</h2>
      <p>{message}</p>
      {requestId && <p className="text-sm text-muted">Reference for the support team: {requestId}</p>}
      {/* Asking again cannot change a refusal, so there is no Retry for it. */}
      {isForbidden && <p className="mt-3"><Link className="btn" to="/">Go to the start page</Link></p>}
      {!isForbidden && onRetry && <button type="button" className="btn mt-3" onClick={onRetry}>Retry</button>}
    </div>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded border border-line p-4">
      <h2>{title}</h2>
      {children && <div className="text-muted">{children}</div>}
    </div>
  )
}

/** Grey bars while something loads. Screen readers hear the label. */
export function Skeleton({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div role="status" className="grid gap-2 py-2">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} aria-hidden="true" className="h-4 rounded bg-line motion-safe:animate-pulse" style={{ width: `${100 - (index % 3) * 15}%` }} />
      ))}
    </div>
  )
}
