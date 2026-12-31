import { useState } from 'react'
import { Link } from 'react-router'
import { useConfig } from '../../api/config'
import DataTable, { type Column } from '../../components/DataTable'
import Icon from '../../components/Icon'
import { StaleNote } from '../../components/Section'
import { ErrorState, Skeleton } from '../../components/States'
import Value, { DateText } from '../../components/Value'
import { formatDay, formatNumber } from '../../lib/format'
import { WORK_STATUSES } from '../../lib/words'
import SharedFilters from '../atlas/SharedFilters'
import { useOptions } from '../atlas/queries'
import { useAtlasView } from '../atlas/useAtlasView'
import { useUser } from '../auth/AuthProvider'
import { useIsLive } from '../live/LiveProvider'
import { listAddress, NO_STATUS, QUEUES, readList, type Figures } from './model'
import QueueList, { Mismatch } from './QueueList'
import { useFigures } from './queries'

type Filters = Readonly<Record<string, string>>

export default function DashboardPage() {
  const { user } = useUser()
  const options = useOptions()
  const atlas = useAtlasView(options.data)
  const [showFilters, setShowFilters] = useState(false)
  const { filters } = atlas.view
  const figures = useFigures(filters)
  const list = readList(atlas.params)
  const active = Object.keys(filters).length
  const retry = () => void figures.refetch()

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        {list ? <p className="font-medium"><Link to={`/dashboard?${new URLSearchParams(filters)}`}>Back to the dashboard</Link></p> : <h1>Dashboard</h1>}
        <LiveStatus updatedAt={figures.dataUpdatedAt} />
      </div>
      <p className="mb-3 flex flex-wrap gap-x-6 text-sm"><span>Area: <Value>{user.jurisdiction?.name}</Value></span><ReportingWeek /></p>
      <button type="button" className="btn mb-3 lg:hidden" aria-expanded={showFilters} aria-controls="dashboard-filters" onClick={() => setShowFilters(!showFilters)}>Filters{active > 0 && ` (${active})`}</button>
      <div id="dashboard-filters" className={`mb-4 ${showFilters ? '' : 'hidden lg:block'}`}><SharedFilters atlas={atlas} options={options} /></div>

      {figures.data && figures.error && <StaleNote onRetry={retry} />}
      {list ? <QueueList key={`${list.name} ${list.workStatus}`} list={list} filters={filters} figures={figures.isFetching ? null : figures.data ?? null} /> : (
        <>
          <title>Dashboard · ASR ATLAS</title>
          {figures.data ? <FigureParts figures={figures.data} filters={filters} />
            : figures.error ? <ErrorState error={figures.error} onRetry={retry} /> : <Skeleton label="Loading figures" lines={8} />}
        </>
      )}
    </>
  )
}

function LiveStatus({ updatedAt }: { updatedAt: number }) {
  const isLive = useIsLive()
  return (
    <p role="status" className="flex items-center gap-1.5 text-sm font-medium">
      <Icon name={isLive ? 'check' : 'warning'} className={isLive ? 'text-brand' : 'text-suspected'} />
      {isLive ? 'Live' : <span>Reconnecting, last updated {updatedAt ? <DateText value={new Date(updatedAt).toISOString()} withTime /> : 'not yet'}</span>}
    </p>
  )
}

function ReportingWeek() {
  const { data } = useConfig()
  const week = data?.reportingWeek
  return <span>Reporting week: {week?.from && week.to ? <>{formatDay(week.from) ?? 'Date not readable'} to {formatDay(week.to) ?? 'Date not readable'}</> : <Value>{null}</Value>}</span>
}

function NumberLink({ to, count, label, className = '' }: { to: string; count: number; label: string; className?: string }) {
  return <Link to={to} aria-label={`${label}: ${formatNumber(count)}`} className={`inline-flex min-h-11 min-w-11 items-center tabular-nums ${className}`}>{formatNumber(count)}</Link>
}

function FigureParts({ figures, filters }: { figures: Figures; filters: Filters }) {
  return (
    <div className="grid grid-cols-1 gap-6">
      <section aria-labelledby="queues">
        <h2 id="queues" className="mb-2">Needs action</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {QUEUES.map(({ name, label, unit }) => {
            const queue = figures.queues.find((item) => item.name === name)
            if (!queue) return null
            return (
              <li key={name} className="rounded border border-line px-4 py-3">
                <h3 className="font-semibold">{label}</h3>
                <p><NumberLink to={listAddress(filters, name)} count={queue.count} label={label} className="text-2xl font-semibold" /> {unit[queue.count === 1 ? 0 : 1]}</p>
                {queue.count > 0 && <p className="text-sm">Oldest: {queue.oldestDays === null ? <Value>{null}</Value> : `${formatNumber(queue.oldestDays)} ${queue.oldestDays === 1 ? 'day' : 'days'}`}, with <Value>{queue.oldestOwner}</Value></p>}
                {queue.rule && <p className="text-sm text-muted">{queue.rule}</p>}
              </li>
            )
          })}
        </ul>
      </section>
      <StatusBars figures={figures} filters={filters} />
      <MandalTable figures={figures} filters={filters} />
    </div>
  )
}

const COLOURS = { 'Not started': 'bg-not-started', 'In progress': 'bg-in-progress', Halted: 'bg-halted', 'Completed, handover pending': 'bg-brand', 'Handed over': 'bg-existing' } as const

/** The bars are drawn inside a real table, so a screen reader reads the same names and numbers. */
function StatusBars({ figures: { statuses, totalWorks }, filters }: { figures: Figures; filters: Filters }) {
  const countOf = (wanted: string | null) => statuses.find(({ status }) => status === wanted)?.count ?? 0
  const rows = [
    ...WORK_STATUSES.map((status) => ({ key: status as string, label: status as string, count: countOf(status), colour: COLOURS[status] as string })),
    ...(countOf(null) > 0 ? [{ key: NO_STATUS, label: 'Status not recorded', count: countOf(null), colour: 'bg-other-road' }] : []),
  ]
  const longest = Math.max(1, ...rows.map(({ count }) => count))
  return (
    <section aria-labelledby="by-status">
      <h2 id="by-status" className="mb-2">Works by status</h2>
      <table className="w-full max-w-3xl">
        <caption className="sr-only">Number of works in each status</caption>
        <thead className="sr-only"><tr><th scope="col">Status</th><th scope="col">Works</th></tr></thead>
        <tbody>
          {rows.map(({ key, label, count, colour }) => (
            <tr key={key}>
              <th scope="row" className="w-36 pr-3 text-left text-sm font-medium sm:w-56">{label}</th>
              <td>
                <span className="flex items-center gap-2">
                  {count > 0 && <span aria-hidden="true" data-bar={key} className={`h-4 min-w-0.5 rounded-r ${colour}`} style={{ width: `${(count / longest) * 80}%` }} />}
                  <NumberLink to={listAddress(filters, 'works', { workStatus: key })} count={count} label={label} className="shrink-0 font-semibold" />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">All works: <NumberLink to={listAddress(filters, 'works')} count={totalWorks} label="All works" className="font-semibold" /></p>
      {statuses.reduce((sum, { count }) => sum + count, 0) !== totalWorks && <Mismatch>The status numbers do not add up to all works.</Mismatch>}
    </section>
  )
}

function MandalTable({ figures: { mandals, totalWorks }, filters }: { figures: Figures; filters: Filters }) {
  type Mandal = Figures['mandals'][number]
  const nameOf = ({ label }: Mandal) => label ?? 'Mandal not recorded'
  const columns: Column<Mandal>[] = [
    { key: 'mandal', header: 'Mandal', render: (mandal) => <strong className="inline-flex min-h-11 items-center lg:min-h-8"><Value>{mandal.label}</Value></strong> },
    { key: 'works', header: 'All works', align: 'right', render: (mandal) => <NumberLink to={listAddress(filters, 'works', { mandal: mandal.value })} count={mandal.works} label={`${nameOf(mandal)}, all works`} className="justify-end lg:min-h-8" /> },
    ...QUEUES.map(({ name, label }): Column<Mandal> => ({
      key: name, header: name === 'awaiting-handover' ? 'Awaiting handover' : label, align: 'right',
      render: (mandal) => <NumberLink to={listAddress(filters, name, { mandal: mandal.value })} count={mandal.queues[name]} label={`${nameOf(mandal)}, ${label.toLowerCase()}`} className="justify-end lg:min-h-8" />,
    })),
  ]
  return (
    <section aria-labelledby="by-mandal">
      <h2 id="by-mandal" className="mb-2">By mandal</h2>
      <DataTable caption="Works and queues in each mandal" columns={columns} rows={mandals} rowKey={({ value }) => value} total={mandals.length} />
      {mandals.reduce((sum, { works }) => sum + works, 0) > totalWorks && <p className="mt-1 text-sm">A work that serves two mandals is counted in both rows, so the rows can add up to more than all works.</p>}
    </section>
  )
}
