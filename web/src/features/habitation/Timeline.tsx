import { Link } from 'react-router'
import { describeError } from '../../api/errors'
import Photo from '../../components/Photo'
import Value, { DateText } from '../../components/Value'
import { formatNumber } from '../../lib/format'
import type { Visit } from './model'
import type { useTimeline } from './queries'

export function Timeline({ timeline }: { timeline: ReturnType<typeof useTimeline> }) {
  const visits = timeline.data?.pages.flatMap((page) => page.items) ?? []
  const total = timeline.data?.pages[0]?.total ?? 0
  if (total === 0) return <p>No engineer visit is recorded.</p>
  return (
    <>
      <ol aria-label="Engineer visits, newest first">{visits.map((visit) => <VisitRow key={visit.id} visit={visit} />)}</ol>
      <p className="mt-2 text-sm text-muted">Showing {formatNumber(visits.length)} of {formatNumber(total)}</p>
      {timeline.isFetchNextPageError && <p role="alert" className="text-sm text-halted">{describeError(timeline.error).title}.</p>}
      {timeline.hasNextPage && <button type="button" className="btn mt-1" disabled={timeline.isFetchingNextPage} onClick={() => timeline.fetchNextPage()}>{timeline.isFetchingNextPage ? 'Loading…' : 'Show older visits'}</button>}
    </>
  )
}

function VisitRow({ visit }: { visit: Visit }) {
  return (
    <li className="break-inside-avoid border-b border-line py-2.5">
      <p><strong><DateText value={visit.happenedAt} withTime /></strong> · <Value>{visit.engineer}</Value></p>
      <p className="text-sm">
        Work: {visit.workId ? <Link to={`/works/${encodeURIComponent(visit.workId)}`}>{visit.workName ?? visit.workId}</Link> : <Value>{visit.workName}</Value>}
        {' '}· Report: <Value>{visit.reportState}</Value>
      </p>
      {visit.note && <p className="text-sm break-words">{visit.note}</p>}
      {visit.photos.length > 0
        ? <div className="mt-2 flex flex-wrap gap-2">{visit.photos.map((photo) => <Photo key={photo.id} photo={photo} />)}</div>
        : <p className="text-sm text-muted">No photo with this visit</p>}
    </li>
  )
}
