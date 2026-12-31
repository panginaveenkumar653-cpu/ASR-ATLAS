import { useCallback, useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import { isOptions, isQueuePage, isQueues } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import ExportButton from '../components/ExportButton.jsx'
import FilterPanel from '../components/FilterPanel.jsx'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { ErrorState } from '../components/States.jsx'
import Value, { DateValue } from '../components/Value.jsx'
import { queueColumns } from '../config/columns.jsx'
import { filterQuery, filterText, joinQuery, readFilters } from '../config/filters.js'
import { QUEUES } from '../config/queues.js'
import { LiveStatus, useLive } from '../live/LiveProvider.jsx'

const withQuery = (path, ...parts) => [path, joinQuery(...parts)].filter(Boolean).join('?')

export default function DashboardPage() {
  const [params, setParams] = useSearchParams()
  const filters = readFilters(params)
  const query = filterQuery(filters) // the same text for the numbers, the list and the export
  const queue = QUEUES.find(({ key }) => key === params.get('queue'))
  const paging = usePaging()

  const options = useApi('/atlas/filter-options', isOptions)
  const summary = useApi(withQuery('/dashboard/queues', query), isQueues)
  const listPath = queue && `/dashboard/queues/${queue.key}`
  const list = useApi(queue ? withQuery(`${listPath}/rows`, query, paging.query) : null, isQueuePage)

  const { refresh: refreshSummary } = summary
  const { refresh: refreshList } = list
  const refresh = useCallback(() => { refreshSummary(); refreshList() }, [refreshSummary, refreshList])
  const connected = useLive('dashboard', 'all', refresh)

  // On a phone the list is below the numbers, so move to it when one is opened.
  const listTitle = useRef(null)
  useEffect(() => { if (queue) listTitle.current?.scrollIntoView?.({ block: window.innerWidth < 640 ? 'start' : 'nearest' }) }, [queue])

  function changeFilters(values) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      for (const [name, value] of Object.entries({ ...values, page: '' })) {
        if (value) next.set(name, value)
        else next.delete(name)
      }
      return next
    })
  }

  const itemFor = (key) => summary.data?.items.find((item) => item.key === key)
  const filterCount = Object.keys(filters).length
  const item = queue && itemFor(queue.key)
  const exportPath = queue && withQuery(`${listPath}/export`, query, 'format=csv')
  // While one of the two is still being refreshed, they may differ for a moment.
  const settled = !summary.refreshing && !list.refreshing

  return (
    <>
      <h1>Dashboard</h1>
      <p className="intro">Work that needs someone to act. Select a number to open exactly those records.</p>
      <LiveStatus connected={connected} failed={summary.refreshFailed || list.refreshFailed} onRefresh={refresh} />
      <details className="filter-box">
        <summary>Filters{filterCount > 0 && ` (${filterCount} on)`}</summary>
        <FilterPanel filters={filters} request={options} onChange={changeFilters} onClear={() => setParams(queue ? { queue: queue.key } : {})} />
      </details>
      {filterCount > 0 && <p><strong>Showing only:</strong> {filterText(filters, options.data)}</p>}

      {summary.status === 'error' && <ErrorState error={summary.error} onRetry={summary.reload} />}
      {summary.status !== 'error' && (
        <ul className="queues" aria-label="Queues">
          {QUEUES.map(({ key, label, unit }) => (
            <li key={key}>
              <Queue label={label} unit={unit} count={itemFor(key)?.count} loading={summary.status === 'loading'}
                to={`/dashboard?${joinQuery(`queue=${key}`, query)}`} isOpen={key === queue?.key} />
            </li>
          ))}
        </ul>
      )}
      {summary.data && <p><small>Counted by the server on <DateValue value={summary.data.asOf} />. Test entries are not counted.</small></p>}

      {!queue && <p className="state">No list is open. Select a number above.</p>}
      {queue && (
        <section aria-labelledby="queue-title">
          <h2 id="queue-title" ref={listTitle}>{queue.label}</h2>
          {summary.data && <p className="intro">Rule: <Value>{item?.rule}</Value></p>}
          {item?.someNotChecked === true && (
            <p className="notice notice-warning"><strong>! Not complete.</strong> Some records could not be checked because information is not recorded. They are not in this number.</p>
          )}
          {list.status === 'ready' && <ExportButton key={exportPath} path={exportPath} fileName={`asr-atlas-${queue.key}.csv`} total={list.data.total} />}
          <RecordList
            caption={queue.label} columns={queueColumns({ isBills: queue.isBills, asOf: list.data?.asOf })} request={list}
            paging={paging} summaryCount={settled ? item?.count : undefined} stacked
          />
        </section>
      )}
    </>
  )
}

function Queue({ label, unit, count, loading, to, isOpen }) {
  // No number means nothing to open, so it is not a link.
  if (!Number.isInteger(count)) return <div className="queue"><span>{label}</span><span>{loading ? 'Loading…' : <Value />}</span></div>
  return (
    <Link className="queue" to={to} aria-current={isOpen ? 'true' : undefined}>
      <span>{label}</span>
      <strong>{count.toLocaleString('en-IN')}</strong>
      <small>{unit}{isOpen && ' · open below'}</small>
    </Link>
  )
}
