import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { isFeatures } from '../api/checks.js'
import { describeError } from '../api/errors.js'
import { useApi } from '../api/useApi.js'
import { joinQuery } from '../config/filters.js'
import AccessBadge from './AccessBadge.jsx'
import Legend from './Legend.jsx'
import { hasBaseMap } from './mapStyle.js'
import { Loading } from './States.jsx'
import Value, { Details, RecordName, Villages } from './Value.jsx'

const MapView = lazy(() => import('./MapView.jsx')) // large file, loaded only here
const NOTHING = []
const KINDS = ['habitation', 'road', 'structure']

export function countKinds(features) {
  const counts = { habitation: 0, road: 0, structure: 0 }
  for (const { properties } of features) counts[properties.recordKind] += 1
  return counts
}

// When the whole filtered area is in view, the map must hold every mapped record.
export function mapMismatch(counts, bounds, bbox, features) {
  const [west, south, east, north] = bounds
  const allInView = bbox[0] <= west && bbox[1] <= south && bbox[2] >= east && bbox[3] >= north
  if (!allInView) return false
  const drawn = countKinds(features)
  return KINDS.some((kind) => drawn[kind] !== counts[kind].mapped)
}

// `summary` is null while a new filter loads. The map then shows nothing old.
export default function AtlasMap({ query, summary, focus }) {
  const [start, setStart] = useState(null)
  const [view, setView] = useState(null)
  const [problem, setProblem] = useState(null)

  // Remember the first known area, then keep one map alive while filters change.
  useEffect(() => {
    if (!start && (focus || summary?.bounds)) setStart({ bounds: summary?.bounds, focus })
  }, [start, summary, focus])

  if (!start) {
    return summary ? <p className="state">None of these records has a location, so there is nothing to draw on the map.</p> : <Loading label="Loading map" />
  }
  return (
    <section aria-label="Map">
      {!hasBaseMap && <p className="notice notice-warning">Base map not set. Records are drawn on a plain background until the district approves a map source.</p>}
      {problem && <p className="notice notice-warning" role="alert">{problem}</p>}
      <Suspense fallback={<Loading label="Loading map" />}>
        <MapWithRecords {...{ query, summary, start, view, setView, setProblem }} />
      </Suspense>
      <Legend />
    </section>
  )
}

function MapWithRecords({ query, summary, start, view, setView, setProblem }) {
  const [shown, setShown] = useState({ query: null, features: NOTHING })
  const [selectedIds, setSelectedIds] = useState(NOTHING)
  const path = view && `/atlas/features?${joinQuery(query, `bbox=${view.bbox.join()}&zoom=${view.zoom}`)}`
  const request = useApi(path, isFeatures)

  // While the user moves the map, keep the last records of the SAME filter.
  useEffect(() => {
    if (request.status === 'ready') setShown({ query, features: request.data.features })
  }, [request.status, request.data, query])
  const features = shown.query === query ? shown.features : NOTHING

  const selected = useMemo(() => {
    const found = {}
    for (const { properties } of features) if (selectedIds.includes(properties.stableId)) found[properties.stableId] = properties
    return Object.values(found)
  }, [features, selectedIds])
  const handleView = useCallback((next) => setView(next), [setView])
  const inView = countKinds(features)
  const mismatch = request.status === 'ready' && summary?.bounds && mapMismatch(summary.counts, summary.bounds, view.bbox, request.data.features)

  return (
    <>
      <MapView features={features} startBounds={start.bounds} bounds={summary?.bounds} focus={start.focus} onViewChange={handleView} onSelect={setSelectedIds} onProblem={setProblem} />
      <p role="status" className="map-status">
        {request.status === 'loading' && 'Loading records for this view…'}
        {request.status === 'ready' && `In this view: ${inView.habitation.toLocaleString('en-IN')} villages, ${inView.road.toLocaleString('en-IN')} roads, ${inView.structure.toLocaleString('en-IN')} structures. Select one for details.`}
      </p>
      {request.status === 'error' && (
        <p className="notice notice-warning" role="alert">
          Map records not updated. {describeError(request.error).title}.{' '}
          <button type="button" onClick={request.reload}>Try again</button>
        </p>
      )}
      {mismatch && <p className="notice notice-warning" role="alert">The map does not hold the same number of records as the count above. Report this to the data team.</p>}
      {selected.length > 0 && (
        <section className="selected" aria-label="Selected on the map">
          <h2>Selected on the map ({selected.length})</h2>
          <button type="button" onClick={() => setSelectedIds(NOTHING)}>Close</button>
          {selected.map((row) => <SelectedRecord key={row.stableId} row={row} />)}
        </section>
      )}
    </>
  )
}

function SelectedRecord({ row }) {
  const isVillage = row.recordKind === 'habitation'
  return (
    <article>
      <h3><RecordName row={row} /></h3>
      <Details items={isVillage
        ? [['ID', <Value>{row.stableId}</Value>], ['Road access', <AccessBadge value={row.accessStatus} />], ['Doli status', <Value>{row.doliStatus}</Value>]]
        : [['ID', <Value>{row.stableId}</Value>], ['Type', <Value>{row.type}</Value>], ['Status', <Value>{row.status}</Value>], ['Village', <Villages names={row.villages} />]]}
      />
      <Link to={`/${isVillage ? 'villages' : 'works'}/${encodeURIComponent(row.stableId)}`}>{isVillage ? 'Open village page' : 'Open work page'}</Link>
    </article>
  )
}
