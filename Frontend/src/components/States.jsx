import { Link } from 'react-router'
import { describeError } from '../api/errors.js'

export function Loading({ label = 'Loading' }) {
  return <p className="state" role="status">{label}…</p>
}

export function EmptyState({ title, children }) {
  return (
    <div className="state">
      <h2>{title}</h2>
      {children}
    </div>
  )
}

export function ErrorState({ error, onRetry }) {
  const { title, message } = describeError(error)
  return (
    <div className="state state-error" role="alert">
      <h2>{title}</h2>
      <p>{message}</p>
      {onRetry && error?.kind !== 'refused' && (
        <button type="button" onClick={onRetry}>Try again</button>
      )}
    </div>
  )
}

export function AccessRefused() {
  const { title, message } = describeError({ kind: 'refused' })
  return (
    <div className="state state-error" role="alert">
      <h1>{title}</h1>
      <p>{message}</p>
      <p><Link className="button" to="/">Go to my start page</Link></p>
    </div>
  )
}
