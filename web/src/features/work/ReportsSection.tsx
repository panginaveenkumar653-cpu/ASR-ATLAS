import { Link } from 'react-router'
import Photo from '../../components/Photo'
import { Facts, LongList } from '../../components/Section'
import Value, { DateText } from '../../components/Value'
import { useUser } from '../auth/AuthProvider'
import { mayOpen } from '../auth/roles'
import { AI_WORDS, isWaiting, type Report, type Viewpoint } from './model'

export function Viewpoints({ viewpoints }: { viewpoints: readonly Viewpoint[] }) {
  if (viewpoints.length === 0) return <p>No viewpoint is recorded.</p>
  return (
    <ul aria-label="Viewpoints" className="grid gap-3">
      {viewpoints.map((viewpoint) => (
        <li key={viewpoint.id}>
          <h3 className="font-semibold"><Value>{viewpoint.name}</Value></h3>
          {viewpoint.photos.length === 0 ? <p className="text-sm text-muted">No photo from this viewpoint</p> : (
            <div className="flex flex-wrap gap-3">
              {viewpoint.photos.map((photo) => (
                <div key={photo.id} className="w-36"><Photo photo={{ ...photo, viewpoint: viewpoint.name }} /><p className="text-xs"><Value>{photo.reportState}</Value></p></div>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

export function Reports({ reports }: { reports: readonly Report[] }) {
  const newestFirst = [...reports].sort((a, b) => (b.reportedAt ?? '').localeCompare(a.reportedAt ?? ''))
  const waiting = newestFirst.filter(isWaiting)
  const reviewed = newestFirst.filter((report) => !isWaiting(report))
  return (
    <div className="grid gap-4">
      {waiting.length > 0 && (
        <section aria-labelledby="awaiting" className="rounded border-2 border-dashed border-field p-3">
          <h3 id="awaiting" className="font-semibold">Reported, awaiting review</h3>
          <p className="text-sm text-muted">Not accepted yet, so these do not change the progress at the top of the page.</p>
          <LongList label="Reports awaiting review" items={waiting} first={3} keyOf={({ id }) => id} render={(report) => <ReportRow report={report} />} />
        </section>
      )}
      <div>
        <h3 className="font-semibold">Reviewed reports</h3>
        {reviewed.length === 0 ? <p>No reviewed report is recorded.</p> : <LongList label="Reviewed reports" items={reviewed} first={4} keyOf={({ id }) => id} render={(report) => <ReportRow report={report} />} />}
      </div>
    </div>
  )
}

function ReportRow({ report }: { report: Report }) {
  const { user } = useUser()
  return (
    <>
      <p><strong>Week of <DateText value={report.weekOf} /></strong> · {report.state}</p>
      <Facts items={[
        [isWaiting(report) ? 'Reported progress' : 'Progress', report.progressPercent === null ? <Value>{null}</Value> : `${report.progressPercent}%`],
        ['Stage', <Value>{report.stage}</Value>], ['Engineer', <Value>{report.engineer}</Value>], ['Reported', <DateText value={report.reportedAt} withTime />],
      ]} />
      {report.state === 'Reported, awaiting review' && mayOpen(user.role, 'review') && <p className="my-1 print:hidden"><Link className="btn" to={`/reviews/${encodeURIComponent(report.id)}`}>Review this report</Link></p>}
      {report.note && <p className="text-sm break-words">{report.note}</p>}
      {!isWaiting(report) && <p className="text-sm">{report.state} by <Value>{report.reviewedBy}</Value>, <DateText value={report.reviewedAt} />{report.reviewNote && `: ${report.reviewNote}`}</p>}
      {report.comparisons.map(({ id, viewpoint, result, decision }) => (
        <div key={id} className="mt-1 border-l-4 border-line pl-3 text-sm">
          <p>AI advice for <Value>{viewpoint}</Value>: <strong>{AI_WORDS[result]}</strong></p>
          <p>Engineer’s decision: {decision ? <><strong><Value>{decision.decision}</Value></strong> by <Value>{decision.decidedBy}</Value>, <DateText value={decision.decidedAt} />{decision.note && `: ${decision.note}`}</> : 'Not decided yet'}</p>
        </div>
      ))}
    </>
  )
}
