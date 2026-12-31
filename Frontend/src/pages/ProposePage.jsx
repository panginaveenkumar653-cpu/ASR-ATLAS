import { useState } from 'react'
import { useNavigate } from 'react-router'
import { isOptions, isProposal, isSearchResult } from '../api/checks.js'
import { apiGet, apiPost } from '../api/client.js'
import { newRequestId } from '../api/requestId.js'
import { useApi } from '../api/useApi.js'
import { ErrorState, Loading } from '../components/States.jsx'
import Value, { Details } from '../components/Value.jsx'

const BLANK = { name: '', mandal: '', gp: '', latitude: '', longitude: '', households: '', note: '' }

export function findMistakes(form) {
  const mistakes = {}
  const between = (text, limit) => text.trim() !== '' && Math.abs(Number(text)) <= limit
  if (!form.name.trim()) mistakes.name = 'Enter the habitation name.'
  if (!form.mandal) mistakes.mandal = 'Choose the mandal.'
  if (!form.gp) mistakes.gp = 'Choose the gram panchayat.'
  if (!between(form.latitude, 90)) mistakes.latitude = 'Enter a latitude, or use this phone’s location.'
  if (!between(form.longitude, 180)) mistakes.longitude = 'Enter a longitude, or use this phone’s location.'
  if (form.households.trim() && !/^\d+$/.test(form.households.trim())) mistakes.households = 'Enter a whole number, or leave it empty.'
  return mistakes
}

export default function ProposePage() {
  const options = useApi('/atlas/filter-options', isOptions)
  return (
    <>
      <h1>Propose a habitation</h1>
      <p className="intro">For a habitation missing from the atlas. We first check for places that may be the same. An officer then approves or rejects it.</p>
      {options.status === 'loading' && <Loading label="Loading mandals" />}
      {options.status === 'error' && <ErrorState error={options.error} onRetry={options.reload} />}
      {options.status === 'ready' && <ProposalForm options={options.data.filters} />}
    </>
  )
}

function ProposalForm({ options }) {
  const navigate = useNavigate()
  const [form, setForm] = useState(BLANK)
  const [mistakes, setMistakes] = useState({})
  const [requestId] = useState(newRequestId)
  const [duplicates, setDuplicates] = useState(null) // null = not checked yet
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [accuracy, setAccuracy] = useState(null)
  const [locationMessage, setLocationMessage] = useState('')

  const real = (list) => (list ?? []).filter((option) => option.label)
  const gps = real(options.gp).filter((option) => option.mandal === form.mandal)

  function change(values) {
    setForm((current) => ({ ...current, ...values }))
    if ('latitude' in values || 'longitude' in values) setAccuracy(null)
  }

  function findMyLocation() {
    if (!navigator.geolocation) return setLocationMessage('This device cannot give a location. Enter it by hand.')
    setLocationMessage('Finding your location…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        change({ latitude: String(coords.latitude), longitude: String(coords.longitude) })
        setAccuracy(Math.round(coords.accuracy))
        setLocationMessage(`Location found, accurate to about ${Math.round(coords.accuracy)} m.`)
      },
      () => setLocationMessage('Location not available. Allow location access, or enter it by hand.'),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  }

  async function run(action) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (failure) {
      setError(failure)
    }
    setBusy(false)
  }

  function checkDuplicates(event) {
    event.preventDefault()
    const found = findMistakes(form)
    setMistakes(found)
    if (Object.keys(found).length > 0) return
    const query = new URLSearchParams({ name: form.name.trim(), mandal: form.mandal, gp: form.gp, latitude: form.latitude.trim(), longitude: form.longitude.trim() })
    run(async () => {
      const data = await apiGet(`/habitation-proposals/duplicates?${query}`, { check: isSearchResult })
      setConfirmed(false)
      setDuplicates(data.items)
    })
  }

  const submit = () => run(async () => {
    const saved = await apiPost('/habitation-proposals', {
      requestId,
      name: form.name.trim(),
      mandal: form.mandal,
      gp: form.gp,
      latitude: Number(form.latitude),
      longitude: Number(form.longitude),
      accuracyMetres: accuracy,
      households: form.households.trim() ? Number(form.households) : null,
      note: form.note.trim() || null,
      duplicatesSeen: duplicates.map((village) => village.stableId),
    }, isProposal)
    navigate(`/proposals/${encodeURIComponent(saved.proposalId)}`)
  })

  if (duplicates) {
    return (
      <section>
        <h2>{duplicates.length > 0 ? `Is it one of these? (${duplicates.length})` : 'No similar habitation found'}</h2>
        {duplicates.map((village) => (
          <article key={village.stableId} className="card">
            <h3><Value>{village.name}</Value></h3>
            <Details items={[
              ['ID', <Value>{village.stableId}</Value>],
              ['Gram panchayat', <Value>{village.gp}</Value>],
              ['Mandal', <Value>{village.mandal}</Value>],
              ['Distance', Number.isFinite(village.distanceMetres) ? `${Math.round(village.distanceMetres).toLocaleString('en-IN')} m` : <Value />],
              ['Record', village.isProposal === true ? 'Proposal, not yet approved' : 'Official habitation'],
            ]} />
          </article>
        ))}
        {duplicates.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            I have checked. {form.name.trim()} is a different place.
          </label>
        )}
        {error && <ErrorState error={error} />}
        <p className="actions">
          <button type="button" className="primary" disabled={busy || (duplicates.length > 0 && !confirmed)} onClick={submit}>
            {busy ? 'Sending…' : 'Send for approval'}
          </button>
          <button type="button" disabled={busy} onClick={() => { setDuplicates(null); setError(null) }}>Go back and edit</button>
        </p>
      </section>
    )
  }

  const text = (key, label, props) => (
    <Field key={key} label={label} mistake={mistakes[key]}>
      {(aria) => <input {...aria} {...props} value={form[key]} onChange={(event) => change({ [key]: event.target.value })} />}
    </Field>
  )
  const select = (key, label, choices, onChange, disabled) => (
    <Field label={label} mistake={mistakes[key]}>
      {(aria) => (
        <select {...aria} value={form[key]} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
          <option value="">Choose</option>
          {choices.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      )}
    </Field>
  )

  return (
    <form className="form" noValidate onSubmit={checkDuplicates}>
      {text('name', 'Habitation name', { maxLength: 200 })}
      {select('mandal', 'Mandal', real(options.mandal), (mandal) => change({ mandal, gp: '' }))}
      {select('gp', 'Gram panchayat', gps, (gp) => change({ gp }), !form.mandal)}
      <fieldset>
        <legend>Location</legend>
        <p>Stand in the habitation and use this phone’s location, or enter a surveyed point.</p>
        <button type="button" onClick={findMyLocation}>Use my location</button>
        <p role="status">{locationMessage}</p>
        {text('latitude', 'Latitude', { inputMode: 'decimal' })}
        {text('longitude', 'Longitude', { inputMode: 'decimal' })}
      </fieldset>
      {text('households', 'Households (if known)', { inputMode: 'numeric' })}
      {text('note', 'Note for the officer (optional)', { maxLength: 1000 })}
      {error && <ErrorState error={error} />}
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Checking…' : 'Check for duplicates'}</button>
    </form>
  )
}

function Field({ label, mistake, children }) {
  return (
    <label className="field">
      {label}
      {children({ 'aria-invalid': Boolean(mistake) })}
      {mistake && <span className="inline-error" role="alert">{mistake}</span>}
    </label>
  )
}
