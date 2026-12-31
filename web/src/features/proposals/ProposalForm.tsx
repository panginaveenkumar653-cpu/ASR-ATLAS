import { useMutation, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { z } from 'zod'
import { request } from '../../api/client'
import { ApiError, describeError } from '../../api/errors'
import { ErrorState, Skeleton } from '../../components/States'
import Value, { Distance } from '../../components/Value'
import type { LayerData } from '../atlas/MapView'
import { keyOf, type AtlasView } from '../atlas/model'
import { useMapLayers, useOptions } from '../atlas/queries'
import { duplicateKey, duplicatesSchema, spotText, type Asked, type Duplicate, type Spot } from './model'

const MapView = lazy(() => import('../atlas/MapView'))
const ignore = () => {}

/** Details, then the duplicate check, then Save. Save is not offered before the check. */
export default function ProposalForm({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const id = useId()
  const cache = useQueryClient()
  const options = useOptions()
  const [name, setName] = useState('')
  const [mandal, setMandal] = useState('')
  const [gp, setGp] = useState('')
  const [households, setHouseholds] = useState('')
  const [reason, setReason] = useState('')
  const [spot, setSpot] = useState<Spot | null>(null)
  const asked: Asked | null = name.trim() && mandal && gp && spot ? { name: name.trim(), mandal, gp, latitude: spot.latitude, longitude: spot.longitude } : null
  const check = useMutation({ mutationFn: (body: Asked) => request('/proposals/check', { method: 'POST', body, schema: duplicatesSchema }) })
  // An answer about other details is not used.
  const isCurrent = asked !== null && JSON.stringify(check.variables) === JSON.stringify(asked)
  const save = useMutation({
    mutationFn: (body: object) => request('/proposals', { method: 'POST', body, schema: z.unknown() }),
    onSuccess: () => { void cache.invalidateQueries({ queryKey: ['proposals'] }); onSaved() },
    // Someone may have added the same place since the check.
    onError: (error) => { if (error instanceof ApiError && error.kind === 'conflict' && asked) check.mutate(asked) },
  })
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  if (options.error && !options.data) return <ErrorState error={options.error} onRetry={() => void options.refetch()} />
  if (!options.data) return <Skeleton label="Loading mandals" />
  const gps = options.data.gp?.filter((option) => option.mandal === mandal) ?? []

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4 grid grid-cols-1 gap-3 rounded border border-field p-3">
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1} className="outline-none">New proposal</h2>
      <form aria-label="New proposal" className="grid grid-cols-1 gap-3" onSubmit={(event) => { event.preventDefault(); if (asked) check.mutate(asked) }}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field id={`${id}-name`} label="Name of the habitation"><input id={`${id}-name`} className="field" required maxLength={120} value={name} onChange={({ target }) => setName(target.value)} /></Field>
          <Field id={`${id}-mandal`} label="Mandal"><Choice id={`${id}-mandal`} value={mandal} options={options.data.mandal ?? []} onChange={(value) => { setMandal(value); setGp('') }} /></Field>
          <Field id={`${id}-gp`} label="Gram panchayat"><Choice id={`${id}-gp`} value={gp} options={gps} onChange={setGp} isDisabled={!mandal} /></Field>
          <Field id={`${id}-households`} label="Households, if known"><input id={`${id}-households`} type="number" min={0} step={1} className="field" value={households} onChange={({ target }) => setHouseholds(target.value)} /></Field>
        </div>
        <Field id={`${id}-reason`} label="Reason for this proposal"><textarea id={`${id}-reason`} className="field py-2" rows={2} required maxLength={1000} value={reason} onChange={({ target }) => setReason(target.value)} /></Field>
        <PlacePicker mandal={mandal} spot={spot} onSpot={setSpot} />
        {check.error && isCurrent && <p role="alert" className="font-medium text-halted">Duplicates could not be checked, so nothing can be saved yet. {describeError(check.error).title}. {describeError(check.error).message}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={check.data && isCurrent ? 'btn' : 'btn-primary'} disabled={!asked || !reason.trim() || check.isPending || save.isPending}>{check.isPending ? 'Checking…' : 'Check for duplicates'}</button>
          <button type="button" className="btn" disabled={save.isPending} onClick={onClose}>Cancel</button>
        </div>
      </form>
      {check.data && isCurrent && !check.isPending && (
        <Duplicates key={check.submittedAt} items={check.data.items} isSaving={save.isPending} canSave={Boolean(reason.trim())} onSave={(answers) => save.mutate({
          ...asked, locationSource: spot?.source, accuracyMetres: spot?.accuracyMetres ?? null, households: households === '' ? null : Number(households), reason: reason.trim(), ...answers,
        })} />
      )}
      {save.error && isCurrent && <p role="alert" className="font-medium text-halted">Not saved. {save.error instanceof ApiError && save.error.kind === 'conflict' ? 'The server found a possible duplicate. Look at the list again.' : `${describeError(save.error).title}. ${describeError(save.error).message}`}</p>}
    </section>
  )
}

const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => <div className="grid min-w-0 content-start gap-1"><label htmlFor={id} className="font-medium">{label}</label>{children}</div>
const Choice = ({ id, value, options, onChange, isDisabled = false }: { id: string; value: string; options: readonly { value: string; label: string | null }[]; onChange: (value: string) => void; isDisabled?: boolean }) => (
  <select id={id} className="field" required value={value} disabled={isDisabled} onChange={({ target }) => onChange(target.value)}>
    <option value="">Choose</option>
    {options.map((option) => <option key={option.value} value={option.value}>{option.label ?? 'Not recorded'}</option>)}
  </select>
)

function Duplicates({ items, isSaving, canSave, onSave }: { items: readonly Duplicate[]; isSaving: boolean; canSave: boolean; onSave: (answers: { differentFrom: Pick<Duplicate, 'kind' | 'id'>[]; differentReason: string | null }) => void }) {
  const id = useId()
  const [answers, setAnswers] = useState<Record<string, 'same' | 'different'>>({})
  const [reason, setReason] = useState('')
  const same = items.find((item) => answers[duplicateKey(item)] === 'same')
  const allDifferent = items.every((item) => answers[duplicateKey(item)] === 'different')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  return (
    <div className="grid grid-cols-1 gap-3 border-t border-line pt-3">
      <h3 ref={heading} tabIndex={-1} className="font-semibold outline-none">{items.length === 0 ? 'No possible duplicate was found' : `Possible duplicates: ${items.length}. Is your place one of these?`}</h3>
      {items.length > 0 && (
        <ul aria-label="Possible duplicates" className="grid gap-2">
          {items.map((item) => {
            const key = duplicateKey(item)
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line p-2">
                <span className="min-w-0"><strong><Value>{item.name}</Value></strong>{item.kind === 'proposal' && ' (proposed, not approved)'}<br /><small className="text-muted"><Distance metres={item.distanceMetres} /> away · <Value>{item.gp}</Value> GP, <Value>{item.mandal}</Value> mandal</small></span>
                <fieldset className="flex flex-wrap gap-x-4"><legend className="sr-only">{item.name ?? 'Name not recorded'}</legend>
                  {([['same', 'Same as this'], ['different', 'Different place']] as const).map(([value, label]) => (
                    <label key={value} className="flex min-h-11 items-center gap-2"><input type="radio" name={`${id}-${key}`} className="size-5 accent-brand" checked={answers[key] === value} onChange={() => setAnswers({ ...answers, [key]: value })} />{label}</label>
                  ))}
                </fieldset>
              </li>
            )
          })}
        </ul>
      )}
      {same && (
        <p role="status" className="font-medium">
          This place is already {same.kind === 'village' ? 'recorded' : 'proposed'}, so no new proposal is saved.{' '}
          {same.kind === 'village' && <Link to={`/habitations/${encodeURIComponent(same.id)}`}>Open <Value>{same.name}</Value></Link>}
        </p>
      )}
      {!same && items.length > 0 && allDifferent && (
        <div className="grid max-w-xl gap-1"><label htmlFor={`${id}-why`} className="font-medium">How do you know it is a different place?</label>
          <textarea id={`${id}-why`} className="field py-2" rows={2} maxLength={1000} value={reason} onChange={({ target }) => setReason(target.value)} /></div>
      )}
      {!same && (
        <div>
          <button type="button" className="btn-primary" disabled={isSaving || !canSave || !allDifferent || (items.length > 0 && !reason.trim())}
            onClick={() => onSave({ differentFrom: items.map(({ kind, id: other }) => ({ kind, id: other })), differentReason: items.length > 0 ? reason.trim() : null })}>{isSaving ? 'Saving…' : 'Save proposal'}</button>
          <p className="mt-1 text-sm text-muted">It waits for an officer. It is not in any official count until it is approved.</p>
        </div>
      )}
    </div>
  )
}

const GPS_PROBLEMS: Record<number, string> = { 1: 'This device does not allow its location to be used. Allow it in the browser, or place the point on the map.', 2: 'This device could not find its location. Try outdoors, or place the point on the map.', 3: 'Finding the location took too long. Try again, or place the point on the map.' }

function PlacePicker({ mandal, spot, onSpot }: { mandal: string; spot: Spot | null; onSpot: (spot: Spot) => void }) {
  const [isFinding, setIsFinding] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [mapProblem, setMapProblem] = useState<string | null>(null)
  // The villages of the mandal are on the map, so that a duplicate can be seen before the check.
  const view = useMemo((): AtlasView => ({ filters: mandal ? { mandal } : {}, layers: ['habitations'] }), [mandal])
  const [villages] = useMapLayers(view)
  const data = useMemo<LayerData>(() => ({ habitations: villages?.data ?? null, roads: null, structures: null }), [villages?.data])
  const features = useMemo(() => new Map(villages?.data?.features.map((feature) => [keyOf(feature.properties), feature])), [villages?.data])
  const place = useMemo(() => spot && { name: 'New habitation', location: { latitude: spot.latitude, longitude: spot.longitude }, keepView: spot.source === 'map' }, [spot])
  const onPlace = useCallback(({ latitude, longitude }: { latitude: number; longitude: number }) => {
    setProblem(null)
    onSpot({ latitude: Number(latitude.toFixed(6)), longitude: Number(longitude.toFixed(6)), source: 'map', accuracyMetres: null })
  }, [onSpot])

  function askDevice() {
    if (!('geolocation' in navigator)) { setProblem(GPS_PROBLEMS[2] ?? null); return }
    setIsFinding(true)
    setProblem(null)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setIsFinding(false); onSpot({ latitude: coords.latitude, longitude: coords.longitude, source: 'device', accuracyMetres: Number.isFinite(coords.accuracy) ? coords.accuracy : null }) },
      ({ code }) => { setIsFinding(false); setProblem(GPS_PROBLEMS[code] ?? GPS_PROBLEMS[2] ?? null) },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    )
  }
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium">Location</legend>
      <div className="my-1 flex flex-wrap items-center gap-3">
        <button type="button" className="btn" disabled={isFinding} onClick={askDevice}>{isFinding ? 'Finding…' : 'Use this device’s location'}</button>
        <span>or tap the place on the map.</span>
      </div>
      <p role="status">{spot ? <><strong>{spotText(spot)}</strong>: {spot.latitude.toFixed(5)}, {spot.longitude.toFixed(5)}</> : 'No location chosen yet.'}</p>
      {problem && <p role="alert" className="font-medium text-halted">{problem}</p>}
      <div className="mt-1 h-80 overflow-hidden rounded border border-line">
        <Suspense fallback={<div className="p-4"><Skeleton label="Loading map" /></div>}>
          <MapView data={data} layers={view.layers} features={features} selected={null} place={place} fitKey={mandal} isComplete={Boolean(villages?.data)} freeSpace="all" onPlace={onPlace} onPick={ignore} onProblem={setMapProblem} />
        </Suspense>
      </div>
      {villages?.error && <p role="alert" className="text-sm">The recorded villages are not on this map. {describeError(villages.error).title}. <button type="button" className="btn" onClick={() => void villages.refetch()}>Retry</button></p>}
      {mapProblem && <p className="text-sm text-muted">{mapProblem}</p>}
    </fieldset>
  )
}
