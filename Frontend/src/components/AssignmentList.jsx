import { useState } from 'react'
import { apiPost } from '../api/client.js'
import { describeError } from '../api/errors.js'
import AssignmentTarget from './AssignmentTarget.jsx'
import Value, { DateValue } from './Value.jsx'

export default function AssignmentList({ title, items, onSaved }) {
  return (
    <section>
      <h2>{title} ({items.length.toLocaleString('en-IN')})</h2>
      {items.length === 0 && <p className="state">None assigned.</p>}
      {items.map((item) => <Assignment key={item.assignmentId} item={item} onSaved={onSaved} />)}
    </section>
  )
}

// Ending an assignment keeps its record: the server adds an "Ended" history row.
function Assignment({ item, onSaved }) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function end(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await apiPost(`/assignments/${encodeURIComponent(item.assignmentId)}/end`, { reason: reason.trim() })
      onSaved('Assignment ended. It stays in the history.')
    } catch (failure) {
      setError(failure)
      setBusy(false)
    }
  }

  return (
    <article className="card">
      <p><AssignmentTarget item={item} /></p>
      <p><small>Assigned on <DateValue value={item.assignedAt} /> by <Value>{item.assignedBy}</Value></small></p>
      {!asking && <button type="button" onClick={() => setAsking(true)}>End this assignment</button>}
      {asking && (
        <form className="form" onSubmit={end}>
          <label className="field">
            Reason for ending
            <input autoFocus maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          {error && <p className="inline-error" role="alert">Not saved. {describeError(error).title}. {describeError(error).message}</p>}
          <p className="actions">
            <button type="submit" className="primary" disabled={!reason.trim() || busy}>{busy ? 'Saving…' : 'End assignment'}</button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          </p>
        </form>
      )}
    </article>
  )
}
