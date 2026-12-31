import { Link, useSearchParams } from 'react-router'
import { isAtlasSummary, isOptions, isPage } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import { useAuth } from '../auth/AuthProvider.jsx'
import AtlasMap from '../components/AtlasMap.jsx'
import ExportButton from '../components/ExportButton.jsx'
import FilterPanel from '../components/FilterPanel.jsx'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { ErrorState } from '../components/States.jsx'
import { Rupees } from '../components/Value.jsx'
import VillageSearch from '../components/VillageSearch.jsx'
import { atlasHabitationColumns, atlasWorkColumns } from '../config/columns.jsx'
import { filterQuery, joinQuery, readFilters } from '../config/filters.js'
import { mayOpen } from '../config/roles.js'

const KINDS = [
  { key: 'habitation', label: 'Villages', columns: atlasHabitationColumns },
  { key: 'road', label: 'Roads', columns: atlasWorkColumns },
  { key: 'structure', label: 'Structures', columns: atlasWorkColumns },
]

// "at=longitude,latitude" is added by the village page's "Show on map" link.
function readFocus(params) {
  const [longitude, latitude, extra] = (params.get('at') ?? '').split(',').map((part) => (part ? Number(part) : NaN))
  const valid = extra === undefined && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90
  return valid ? [longitude, latitude] : null
}

export default function AtlasPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const filters = readFilters(params)
  const query = filterQuery(filters) // one string, used four times below
  const kind = KINDS.find((item) => item.key === params.get('kind')) ?? KINDS[0]
  const paging = usePaging()

  const options = useApi('/atlas/filter-options', isOptions)
  const summary = useApi(`/atlas/summary${query && `?${query}`}`, isAtlasSummary)
  const list = useApi(`/atlas/records?${joinQuery(query, `kind=${kind.key}`, paging.query)}`, isPage)
  const exportPath = `/atlas/export?${joinQuery(query, `kind=${kind.key}&format=csv`)}`

  // Any filter or list change goes back to page 1.
  function changeUrl(values) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      for (const [name, value] of Object.entries({ ...values, page: '', at: '' })) {
        if (value) next.set(name, value)
        else next.delete(name)
      }
      return next
    })
  }

  const counts = summary.data?.counts
  const unmapped = counts && KINDS.map(({ key, label }) => ({ label, missing: counts[key].total - counts[key].mapped })).filter((item) => item.missing > 0)

  return (
    <>
      <div className="page-head">
        <h1>Atlas</h1>
        {mayOpen(user.role, 'proposals') && <Link className="button" to="/proposals/new">Propose a habitation</Link>}
      </div>
      <VillageSearch />
      <div className="atlas">
        <FilterPanel filters={filters} request={options} onChange={changeUrl} onClear={() => setParams({ kind: kind.key })} />
        <div className="atlas-main">
          {summary.status === 'error' && <ErrorState error={summary.error} onRetry={summary.reload} />}
          {summary.status !== 'error' && <AtlasMap query={query} summary={summary.data ?? null} focus={readFocus(params)} />}
          {unmapped?.length > 0 && (
            <p>Without a location, so in the list but not on the map: {unmapped.map(({ label, missing }) => `${label} ${missing.toLocaleString('en-IN')}`).join(', ')}.</p>
          )}
          {summary.data && (
            <p>
              Recorded cost of these roads and structures: <strong><Rupees value={summary.data.costRupees} /></strong>. Each work is counted once.
              {summary.data.costMissing > 0 && ` Cost not recorded for ${summary.data.costMissing.toLocaleString('en-IN')} works.`}
            </p>
          )}
        </div>
      </div>
      <section aria-labelledby="list-title">
        <h2 id="list-title">Matching records</h2>
        <div className="tabs" role="group" aria-label="Choose a list">
          {KINDS.map(({ key, label }) => (
            <button key={key} type="button" aria-pressed={key === kind.key} onClick={() => changeUrl({ kind: key })}>
              {label}
              <span className="tab-count">
                {counts ? counts[key].total.toLocaleString('en-IN') : summary.status === 'loading' ? 'Loading…' : 'Not available'}
              </span>
            </button>
          ))}
        </div>
        {list.status === 'ready' && <ExportButton key={exportPath} path={exportPath} fileName={`asr-atlas-${kind.key}.csv`} total={list.data.total} />}
        <RecordList caption={kind.label} columns={kind.columns} request={list} paging={paging} summaryCount={counts?.[kind.key].total} />
      </section>
    </>
  )
}
