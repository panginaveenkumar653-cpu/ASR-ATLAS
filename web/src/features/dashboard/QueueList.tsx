import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '../../components/Badge'
import CallButton from '../../components/CallButton'
import DataTable, { type Column } from '../../components/DataTable'
import { StaleNote } from '../../components/Section'
import { ErrorState, Skeleton } from '../../components/States'
import Value, { DateText, Money } from '../../components/Value'
import { formatNumber } from '../../lib/format'
import ExportButton from '../atlas/ExportButton'
import { titleText } from '../atlas/model'
import { expectedTotal, exportQuery, listTitle, type Figures, type OpenList, type Row } from './model'
import { useQueueList } from './queries'

export const Mismatch = ({ children }: { children: ReactNode }) => <p role="alert" className="text-sm font-medium text-halted">{children} Reload the page, and report it if this stays.</p>

/** The records behind one number. Same filters, same total, same export. */
export default function QueueList({ list, filters, figures }: { list: OpenList; filters: Readonly<Record<string, string>>; figures: Figures | null }) {
  const { data, error, refetch, isFetching, hasNextPage, fetchNextPage, isFetchingNextPage } = useQueueList(filters, list)
  const total = data?.pages.at(-1)?.total
  const title = listTitle(list)
  const query = exportQuery(filters, list)
  // Opening a list is like opening a page: the keyboard and the screen reader start at its heading.
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const expected = figures && expectedTotal(figures, list)
  return (
    <>
      <title>{`${title} · ASR ATLAS`}</title>
      <h1 ref={heading} tabIndex={-1} className="outline-none">{title}</h1>
      {data && total !== undefined ? (
        <>
          {error && <StaleNote onRetry={() => void refetch()} />}
          <div className="my-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="font-medium" data-testid="queue-total">{formatNumber(total)} {total === 1 ? 'record' : 'records'}</p>
            <ExportButton key={query} query={query} total={total} />
            {total > 0 && <p className="text-sm text-muted">Most overdue first</p>}
          </div>
          {!isFetching && expected !== null && expected !== total && <Mismatch>The dashboard number is {formatNumber(expected)}, but this list has {formatNumber(total)}.</Mismatch>}
          <DataTable caption={title} columns={columnsFor(list)} rows={data.pages.flatMap((page) => page.items)} rowKey={({ id }) => id} total={total}
            onLoadMore={hasNextPage ? () => void fetchNextPage() : undefined} isLoadingMore={isFetchingNextPage} />
        </>
      ) : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Skeleton label={`Loading ${title}`} lines={8} />}
    </>
  )
}

function columnsFor({ name }: OpenList): Column<Row>[] {
  const isMissed = name === 'missing-reports'
  return [
    { key: 'work', header: 'Work', render: (row) => (
      <div className="min-w-48"><Link to={`/works/${encodeURIComponent(row.workId)}`}>{titleText({ ...row, id: row.workId })}</Link><br /><StatusBadge status={row.status} sourceText={row.sourceStatus} /></div>
    ) },
    { key: 'village', header: 'Village', render: (row) => <Value>{row.villages?.join(', ') ?? null}</Value> },
    { key: 'mandal', header: 'Mandal', render: (row) => <Value>{row.mandal}</Value> },
    { key: 'reason', header: 'Reason', render: (row) => (
      <div className="min-w-40">
        <Value>{row.reason}</Value>
        {isMissed && <p>Week: {row.week ? <><DateText value={row.week.from} /> to <DateText value={row.week.to} /></> : <Value>{null}</Value>}</p>}
        {name === 'unpaid-bills' && <p>Bill <Value>{row.bill?.number}</Value>, pending <Money amount={row.bill?.pending} /></p>}
      </div>
    ) },
    { key: 'owner', header: isMissed ? 'Responsible in that week' : 'Owner', render: (row) => (
      <div className="min-w-40">
        <Value>{row.owner?.name}</Value>
        {row.owner?.phone && <div><CallButton phone={row.owner.phone} name={row.owner.name} /></div>}
        {isMissed && row.assignedNow && row.assignedNow.name !== row.owner?.name && <p className="text-muted">Assigned now: <Value>{row.assignedNow.name}</Value></p>}
      </div>
    ) },
    { key: 'days', header: 'Days overdue', align: 'right', render: (row) => <Value>{row.daysOverdue}</Value> },
    { key: 'next', header: 'Next action', render: (row) => <div className="min-w-36"><Value>{row.nextAction}</Value></div> },
  ]
}
