import { useState } from 'react'
import { apiPost } from '../api/client.js'
import { describeError } from '../api/errors.js'
import Value, { DateValue, Details } from '../components/Value.jsx'
import { DECISIONS } from './words.js'

export default function DecisionPanel({ comparison, onSaved }) {
  const { humanDecision, canDecide, state } = comparison
  const mayDecide = canDecide === true && ['done', 'failed'].includes(state)
  return (
    <section className="card" aria-labelledby="decision-title">
      <h3 id="decision-title">What the engineer decided</h3>
      {humanDecision && (
        <Details items={[
          ['Decision', <strong><Value>{DECISIONS[humanDecision.decision] ?? humanDecision.decision}</Value></strong>],
          ['Note', <Value>{humanDecision.note}</Value>],
          ['By', <Value>{humanDecision.decidedBy}</Value>],
          ['On', <DateValue value={humanDecision.decidedAt} />],
        ]} />
      )}
      {!humanDecision && !mayDecide && <p><Value /></p>}
      {!humanDecision && mayDecide && <DecisionForm comparison={comparison} onSaved={onSaved} />}
    </section>
  )
}

// No choice is filled in from the AI result: the engineer must look and choose.
function DecisionForm({ comparison, onSaved }) {
  const aiResult = comparison.ai?.result ?? null
  const [decision, setDecision] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const choices = Object.entries(DECISIONS).filter(([key]) => key !== 'no_damage_seen' || aiResult === 'possible_damage')

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await apiPost(`/comparisons/${encodeURIComponent(comparison.comparisonId)}/decision`, { decision, note: note.trim(), aiResultSeen: aiResult })
      onSaved()
    } catch (failure) {
      setError(failure)
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={save}>
      <fieldset>
        <legend>Look at both photos, then choose</legend>
        {choices.map(([key, label]) => (
          <label key={key} className="check"><input type="radio" name="photo-decision" checked={decision === key} onChange={() => setDecision(key)} /> {label}</label>
        ))}
      </fieldset>
      <label className="field">
        What did you see?
        <textarea rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      {error && <p className="inline-error" role="alert">Not saved. {describeError(error).title}. {describeError(error).message}</p>}
      <button type="submit" className="primary" disabled={!decision || !note.trim() || busy}>{busy ? 'Saving…' : 'Save my decision'}</button>
      <small>This is saved beside the AI result. Neither one replaces the other.</small>
    </form>
  )
}
