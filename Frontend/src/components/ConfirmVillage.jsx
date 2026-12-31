import { useState } from 'react'
import { apiPost } from '../api/client.js'
import { describeError } from '../api/errors.js'
import Value from './Value.jsx'

// Suggests a village; saves only after two deliberate clicks by an officer.
// `canConfirm` comes from the server, which must also check the role on POST.
export default function ConfirmVillage({ row, onConfirmed }) {
  const [step, setStep] = useState('idle')
  const [error, setError] = useState(null)
  const village = row.suggestion

  if (!village) return <span className="missing">No suggestion available</span>

  async function save() {
    setStep('saving')
    setError(null)
    try {
      await apiPost(`/works/${encodeURIComponent(row.stableId)}/village-match`, { habitationId: village.habitationId })
      onConfirmed(`Work ${row.stableId} is now linked to ${village.name ?? village.habitationId}.`)
    } catch (failure) {
      setError(failure)
      setStep('idle')
    }
  }

  return (
    <div className="suggestion">
      <strong><Value>{village.name}</Value></strong>
      <small>
        GP: <Value>{village.gp}</Value> · Mandal: <Value>{village.mandal}</Value> · Distance:{' '}
        {Number.isFinite(village.distanceMetres)
          ? `${Math.round(village.distanceMetres).toLocaleString('en-IN')} m`
          : <Value />}
      </small>
      {row.canConfirm !== true && <small>Suggested only. An officer must confirm.</small>}
      {row.canConfirm === true && step === 'idle' && (
        <button type="button" onClick={() => setStep('asking')}>Confirm this village</button>
      )}
      {step !== 'idle' && (
        <div role="group" aria-label={`Confirm village for work ${row.stableId}`}>
          <p>Link this work to this village?</p>
          <button type="button" className="primary" disabled={step === 'saving'} onClick={save}>
            {step === 'saving' ? 'Saving…' : 'Yes, link it'}
          </button>{' '}
          <button type="button" disabled={step === 'saving'} onClick={() => setStep('idle')}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="inline-error">Not saved. {describeError(error).title}. {describeError(error).message}</p>}
    </div>
  )
}
