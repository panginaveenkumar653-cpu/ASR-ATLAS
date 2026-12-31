import { useState } from 'react'
import { isOptions } from '../api/checks.js'
import { apiPost } from '../api/client.js'
import { newRequestId } from '../api/requestId.js'
import { useApi } from '../api/useApi.js'
import SearchBox from './SearchBox.jsx'
import { ErrorState } from './States.jsx'
import { RecordName } from './Value.jsx'

// Adds one area or one work. The server sets the date and the officer's name.
export default function AssignForm({ userId, onSaved }) {
  const options = useApi('/atlas/filter-options', isOptions)
  const [requestId] = useState(newRequestId)
  const [kind, setKind] = useState('work')
  const [work, setWork] = useState(null)
  const [mandal, setMandal] = useState('')
  const [gp, setGp] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const named = (list) => (list ?? []).filter((option) => option.label)
  const mandals = named(options.data?.filters.mandal)
  const gps = named(options.data?.filters.gp).filter((option) => option.mandal === mandal)
  const ready = reason.trim() && (kind === 'work' ? work : mandal) && !busy

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const target = kind === 'work' ? { stableId: work.stableId } : { mandal, gp: gp || null }
    try {
      await apiPost(`/staff/${encodeURIComponent(userId)}/assignments`, { requestId, kind, ...target, reason: reason.trim() })
      onSaved('Assignment added.')
    } catch (failure) {
      setError(failure)
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={save}>
      <fieldset>
        <legend>What do you want to assign?</legend>
        <label className="check"><input type="radio" name="kind" checked={kind === 'work'} onChange={() => setKind('work')} /> A work</label>
        <label className="check"><input type="radio" name="kind" checked={kind === 'area'} onChange={() => setKind('area')} /> An area</label>
      </fieldset>
      {kind === 'work' && (work ? (
        <div className="card">
          <RecordName row={work} /> <small>ID: {work.stableId}</small>{' '}
          <button type="button" onClick={() => setWork(null)}>Change</button>
        </div>
      ) : (
        <SearchBox
          id="work-search" label="Find a work by name or ID" path="/works/search" noneText="No work found."
          onChoose={setWork} renderItem={(item) => <><RecordName row={item} /><small>ID: {item.stableId}</small></>}
        />
      ))}
      {kind === 'area' && options.status === 'error' && <ErrorState error={options.error} onRetry={options.reload} />}
      {kind === 'area' && options.status !== 'error' && (
        <>
          <label className="field">
            Mandal
            <select value={mandal} onChange={(event) => { setMandal(event.target.value); setGp('') }}>
              <option value="">{options.status === 'loading' ? 'Loading…' : 'Choose'}</option>
              {mandals.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="field">
            Gram panchayat
            <select value={gp} disabled={!mandal} onChange={(event) => setGp(event.target.value)}>
              <option value="">Whole mandal</option>
              {gps.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </>
      )}
      <label className="field">
        Reason
        <input maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      {error && <ErrorState error={error} />}
      <button type="submit" className="primary" disabled={!ready}>{busy ? 'Saving…' : 'Add assignment'}</button>
    </form>
  )
}
