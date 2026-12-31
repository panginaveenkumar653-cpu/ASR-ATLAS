import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { describeError } from '../../api/errors'
import { useAction } from '../../api/useAction'
import PhotoInput, { type SentPhoto } from '../../components/PhotoInput'
import { ErrorState, Skeleton } from '../../components/States'
import { snapToLine } from '../../lib/snap'
import type { DamageMark, LayerData } from '../atlas/MapView'
import { keyOf, titleText, type AtlasFeature, type Geometry, type Option, type SearchItem } from '../atlas/model'
import { useOptions } from '../atlas/queries'
import SearchBox from '../atlas/SearchBox'
import { today } from '../work/model'
import { useWork } from '../work/queries'
import { chainageText } from './model'

const MapView = lazy(() => import('../atlas/MapView'))
const ignore = () => {}
interface Spot { latitude: number; longitude: number }
type Stretch = { from: Spot; to: Spot } | { fromChainageMetres: number; toChainageMetres: number }

export default function DamageForm({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const id = useId()
  const cache = useQueryClient()
  const options = useOptions()
  const [road, setRoad] = useState<SearchItem | null>(null)
  const [stretch, setStretch] = useState<Stretch | null>(null)
  const [description, setDescription] = useState('')
  const [passability, setPassability] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [deadline, setDeadline] = useState('')
  const [photos, setPhotos] = useState<SentPhoto[]>([])
  const [isSending, setIsSending] = useState(false)
  const { mutate, isPending, error } = useAction('/damage-records', [])
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  if (options.error && !options.data) return <ErrorState error={options.error} onRetry={() => void options.refetch()} />
  if (!options.data) return <Skeleton label="Loading choices" />
  const { passability: choices, officer: officers } = options.data
  const isReady = road && stretch && description.trim() && passability && ownerId && deadline && !isSending

  function save() {
    if (!road || !stretch) return
    mutate({ roadId: road.id, ...stretch, description: description.trim(), passability, ownerId, deadline, photoIds: photos.map((photo) => photo.id) }, {
      onSuccess: () => { void cache.invalidateQueries({ queryKey: ['damage'] }); onSaved() },
    })
  }
  return (
    <form aria-labelledby={`${id}-title`} className="mb-4 grid grid-cols-1 gap-3 rounded border border-field p-3" onSubmit={(event) => { event.preventDefault(); save() }}>
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1} className="outline-none">New damage record</h2>
      {road
        ? <div className="flex flex-wrap items-center gap-3"><p>Road: <strong>{titleText({ ...road, layer: 'roads' })}</strong></p><button type="button" className="btn" onClick={() => { setRoad(null); setStretch(null) }}>Choose another road</button></div>
        : <SearchBox onlyKind="road" label="Search the road" onChoose={setRoad} />}
      {road && <StretchPicker key={road.id} road={road} onChange={setStretch} />}
      <Field id={`${id}-text`} label="What is damaged?"><textarea id={`${id}-text`} className="field py-2" rows={2} required maxLength={1000} value={description} onChange={({ target }) => setDescription(target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={`${id}-pass`} label="Passability"><Choice id={`${id}-pass`} value={passability} options={choices} onChange={setPassability} /></Field>
        <Field id={`${id}-owner`} label="Who must repair it?"><Choice id={`${id}-owner`} value={ownerId} options={officers} onChange={setOwnerId} /></Field>
        <Field id={`${id}-deadline`} label="Deadline"><input id={`${id}-deadline`} type="date" className="field" required min={today()} value={deadline} onChange={({ target }) => setDeadline(target.value)} /></Field>
      </div>
      <PhotoInput label="Photos of the damage" purpose="damage" photos={photos} onChange={setPhotos} onBusy={setIsSending} />
      {error && <p role="alert" className="font-medium text-halted">Not saved. {describeError(error).title}. {describeError(error).message}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={!isReady || isPending}>{isPending ? 'Saving…' : 'Save damage record'}</button>
        <button type="button" className="btn" disabled={isPending} onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => <div className="grid min-w-0 content-start gap-1"><label htmlFor={id} className="font-medium">{label}</label>{children}</div>
const Choice = ({ id, value, options, onChange }: { id: string; value: string; options: readonly Option[] | null | undefined; onChange: (value: string) => void }) => (
  <>
    <select id={id} className="field" required value={value} disabled={!options?.length} onChange={({ target }) => onChange(target.value)}>
      <option value="">{options?.length ? 'Choose' : 'Not available'}</option>
      {options?.map((option) => <option key={option.value} value={option.value}>{option.label ?? 'Not recorded'}</option>)}
    </select>
    {!options?.length && <p className="text-sm text-halted">The server sent no choices, so a record cannot be saved.</p>}
  </>
)

function StretchPicker({ road, onChange }: { road: SearchItem; onChange: (stretch: Stretch | null) => void }) {
  const [way, setWay] = useState<'map' | 'chainage'>(road.workId ? 'map' : 'chainage')
  const change = (next: 'map' | 'chainage') => { setWay(next); onChange(null) }
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium">Damaged stretch</legend>
      <div className="flex flex-wrap gap-x-4">
        {([['map', 'Start and end on the map'], ['chainage', 'Chainage']] as const).map(([value, label]) => (
          <label key={value} className="flex min-h-11 items-center gap-2"><input type="radio" name="way" className="size-5 accent-brand" checked={way === value} disabled={value === 'map' && !road.workId} onChange={() => change(value)} />{label}</label>
        ))}
      </div>
      {way === 'chainage' ? <Chainage onChange={onChange} /> : road.workId && <LinePicker road={road} workId={road.workId} onChange={onChange} />}
    </fieldset>
  )
}

function Chainage({ onChange }: { onChange: (stretch: Stretch | null) => void }) {
  const id = useId()
  const [values, setValues] = useState({ from: '', to: '' })
  const read = (value: string) => (value.trim() !== '' && Number(value) >= 0 ? Math.round(Number(value) * 1000) : null)
  const [start, end] = [read(values.from), read(values.to)]
  function set(next: typeof values) {
    setValues(next)
    const [from, to] = [read(next.from), read(next.to)]
    onChange(from !== null && to !== null && to > from ? { fromChainageMetres: from, toChainageMetres: to } : null)
  }
  return (
    <div className="grid max-w-md gap-1 sm:grid-cols-2 sm:gap-3">
      {([['from', 'Start, in km from the beginning of the road'], ['to', 'End, in km']] as const).map(([name, label]) => (
        <Field key={name} id={`${id}-${name}`} label={label}><input id={`${id}-${name}`} type="number" min={0} step="any" required className="field" value={values[name]} onChange={({ target }) => set({ ...values, [name]: target.value })} /></Field>
      ))}
      <p role="status" className="sm:col-span-2">{start !== null && end !== null && (end > start ? `${chainageText(start)} to ${chainageText(end)}` : 'The end must be further along than the start.')}</p>
    </div>
  )
}

/** Two taps on the road. Each point moves to the nearest place on the line. */
function LinePicker({ road, workId, onChange }: { road: SearchItem; workId: string; onChange: (stretch: Stretch | null) => void }) {
  const { data: work, error, refetch } = useWork(workId)
  const [next, setNext] = useState<'from' | 'to'>('from')
  const [ends, setEnds] = useState<{ from: Spot | null; to: Spot | null }>({ from: null, to: null })
  const [mapProblem, setMapProblem] = useState<string | null>(null)
  const line: Geometry | null = work?.geometry && work.geometry.type !== 'Point' ? work.geometry : null
  const { data, features, own } = useMemo(() => {
    const feature: AtlasFeature | null = line && { type: 'Feature', geometry: line, properties: { ...road, layer: 'roads' } }
    const all: LayerData = { habitations: null, structures: null, roads: feature && { type: 'FeatureCollection', features: [feature] } }
    return { data: all, own: feature, features: new Map(feature ? [[keyOf(feature.properties), feature]] : []) }
  }, [line, road])
  const marks = useMemo((): DamageMark[] => (['from', 'to'] as const).flatMap((end) => { const at = ends[end]; return at ? [{ id: end, label: end === 'from' ? 'Start' : 'End', geometry: { type: 'Point', coordinates: [at.longitude, at.latitude] } }] : [] }), [ends])
  const onPlace = useCallback((tap: Spot) => {
    const spot = line && snapToLine(line, tap)
    if (!spot) return
    const after = { ...ends, [next]: spot }
    setEnds(after)
    if (next === 'from') setNext('to')
    onChange(after.from && after.to ? { from: after.from, to: after.to } : null)
  }, [line, ends, next, onChange])
  if (error && !work) return <ErrorState error={error} onRetry={() => void refetch()} />
  if (!work) return <Skeleton label="Loading the road line" />
  if (!line) return <p>The line of this road is not recorded. Enter the chainage.</p>
  return (
    <div>
      <div role="group" aria-label="Point to place" className="flex flex-wrap items-center gap-2">
        {([['from', 'Start'], ['to', 'End']] as const).map(([end, label]) => {
          const at = ends[end]
          return <button key={end} type="button" className={next === end ? 'btn-primary' : 'btn'} aria-pressed={next === end} onClick={() => setNext(end)}>{label}: {at ? `${at.latitude.toFixed(5)}, ${at.longitude.toFixed(5)}` : 'not placed'}</button>
        })}
      </div>
      <p role="status" className="my-1">{ends.from && ends.to ? 'Both ends are placed. Choose Start or End to move one.' : `Tap the ${next === 'from' ? 'start' : 'end'} of the damage on the road.`}</p>
      <div className="h-80 overflow-hidden rounded border border-line">
        <Suspense fallback={<div className="p-4"><Skeleton label="Loading map" /></div>}>
          <MapView data={data} layers={ROADS} features={features} selected={own} damage={marks} fitKey={road.id} isComplete={false} freeSpace="all" onPlace={onPlace} onPick={ignore} onProblem={setMapProblem} />
        </Suspense>
      </div>
      {mapProblem && <p className="text-sm text-muted">{mapProblem}</p>}
    </div>
  )
}
const ROADS = ['roads'] as const
