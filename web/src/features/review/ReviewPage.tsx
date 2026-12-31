import { Link, useParams } from 'react-router'
import { Facts, Section, StaleNote } from '../../components/Section'
import { ErrorState, Skeleton } from '../../components/States'
import Value, { DateText } from '../../components/Value'
import { useUrlState } from '../../lib/useUrlState'
import { titleText } from '../atlas/model'
import Decision from './Decision'
import { pairOf, type Review, type ReviewViewpoint } from './model'
import PhotoCompare from './PhotoCompare'
import { Checks, PhotoFacts, PhotoMap } from './PhotoFacts'
import { useReview } from './queries'
import ReportChanges from './ReportChanges'

export default function ReviewPage() {
  const { id = '' } = useParams()
  return <ReviewLoader key={id} id={id} />
}

function ReviewLoader({ id }: { id: string }) {
  const { data, error, refetch } = useReview(id)
  if (data) return <>{error && <StaleNote onRetry={() => void refetch()} />}<ReviewFile review={data} /></>
  return (
    <>
      <title>Review · ASR ATLAS</title>
      <h1 className="mb-3">Review</h1>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Skeleton label="Loading report" lines={8} />}
    </>
  )
}

const nameOf = ({ name }: ReviewViewpoint) => (name?.trim() ? name : 'Name not recorded')
const checksOf = (viewpoint: ReviewViewpoint) => pairOf(viewpoint).now?.checks?.length ?? 0

/** What an officer should know at the moment of accepting. */
function remarksOf({ viewpoints }: Review): string[] {
  const without = viewpoints.filter((viewpoint) => !pairOf(viewpoint).now).map(nameOf)
  const marked = viewpoints.filter((viewpoint) => checksOf(viewpoint) > 0).map(nameOf)
  return [
    viewpoints.length === 0 && 'The report has no photos.',
    without.length > 0 && `No photo this week: ${without.join(', ')}.`,
    marked.length > 0 && `Photos marked for review: ${marked.join(', ')}.`,
  ].filter((remark) => remark !== false)
}

function ReviewFile({ review }: { review: Review }) {
  const { work, week, submittedBy, report, viewpoints } = review
  const name = titleText(work)
  const loaded = { data: review, error: null, retry: () => {} }
  return (
    <>
      <title>{`Review: ${name} · ASR ATLAS`}</title>
      <h1 className="break-words">Review: <Link to={`/works/${encodeURIComponent(work.id)}`}>{name}</Link></h1>
      <p className="my-1 font-medium">{review.state}</p>
      <div className="mb-3">
        <Facts items={[
          ['Village', <Value>{work.villages.join(', ')}</Value>], ['Mandal', <Value>{work.mandal}</Value>],
          ['Week', <><DateText value={week?.from} /> to <DateText value={week?.to} /></>], ['Submitted by', <Value>{submittedBy.name}</Value>],
          ['Device time', <DateText value={report.reportedAt} withTime />], ['Sync time', <DateText value={review.syncedAt} withTime />],
        ]} />
      </div>
      <Section title="Photos" result={loaded}>{() => (viewpoints.length > 0 ? <Photos work={work} viewpoints={viewpoints} /> : <p>This report has no photos.</p>)}</Section>
      <Section title="Report" result={loaded}>{() => <ReportChanges report={report} lastAccepted={review.lastAccepted} />}</Section>
      <Section title="Decision" result={loaded}>{() => <Decision review={review} remarks={remarksOf(review)} />}</Section>
    </>
  )
}

/** One viewpoint at a time, so photos of two sides never stand beside each other. */
function Photos({ work, viewpoints }: { work: Review['work']; viewpoints: readonly ReviewViewpoint[] }) {
  const [params, setParams] = useUrlState()
  const viewpoint = viewpoints.find(({ id }) => id === params.get('viewpoint')) ?? viewpoints[0]
  if (!viewpoint) return null
  const { now, before, refused } = pairOf(viewpoint)
  const choose = (id: string) => { const next = new URLSearchParams(params); next.set('viewpoint', id); setParams(next, { replace: true }) }
  return (
    <div className="grid grid-cols-1 gap-4">
      <div role="group" aria-label="Viewpoint" className="flex flex-wrap gap-2">
        {viewpoints.map((each) => {
          const count = checksOf(each)
          return (
            <button key={each.id} type="button" className={each === viewpoint ? 'btn-primary' : 'btn'} aria-pressed={each === viewpoint} onClick={() => choose(each.id)}>
              {nameOf(each)}{!pairOf(each).now ? ' · no photo' : count > 0 && ` · ${count} to check`}
            </button>
          )
        })}
      </div>
      {refused && <p role="alert" className="font-medium">{refused}</p>}
      <PhotoCompare key={viewpoint.id} viewpoint={nameOf(viewpoint)} now={now} before={before} />
      {now && <Checks photo={now} workId={work.id} />}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PhotoFacts work={work} viewpoint={viewpoint.name} now={now} before={before} />
        <PhotoMap work={work} photo={now} />
      </div>
    </div>
  )
}
