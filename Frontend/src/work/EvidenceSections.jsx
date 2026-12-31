import { useState } from 'react'
import { Link } from 'react-router'
import { isPage } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Value, { DateValue, DayValue, Rupees } from '../components/Value.jsx'
import ReportBadge from '../components/ReportBadge.jsx'
import { AiText } from '../compare/AiPanel.jsx'
import { AI_RESULTS, DECISIONS } from '../compare/words.js'
import { useLive } from '../live/LiveProvider.jsx'
import { Loaded, Section } from './parts.jsx'

const noRows = (data) => data.total === 0

// Links to photos work only for a short time. If one has ended, ask for new links.
export function Photo({ url, alt, onReload }) {
  const [failedUrl, setFailedUrl] = useState(null)
  if (!url || failedUrl === url) {
    return (
      <div className="photo-missing">
        <p>Photo did not load. Its link may have ended.</p>
        <button type="button" onClick={onReload}>Get a new link</button>
      </div>
    )
  }
  return <img src={url} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedUrl(url)} />
}

export function PhotosSection({ path }) {
  const paging = usePaging('photos')
  const request = useApi(`${path}/photos?${paging.query}`, isPage)
  const [openId, setOpenId] = useState(null)
  return (
    <Section id="photos" title="Photos">
      <Loaded request={request} isEmpty={noRows}>
        {({ rows, total }) => {
          const open = rows.find((photo) => photo.photoId === openId)
          return (
            <>
              {open && (
                <figure className="photo-large">
                  <Photo url={open.url} alt={`Full photo, ${open.viewpointName ?? 'viewpoint not recorded'}`} onReload={request.reload} />
                  <button type="button" onClick={() => setOpenId(null)}>Close large photo</button>
                </figure>
              )}
              <ul className="photos">
                {rows.map((photo) => (
                  <li key={photo.photoId} className="card">
                    <Photo url={photo.thumbnailUrl} alt={`Photo, ${photo.viewpointName ?? 'viewpoint not recorded'}`} onReload={request.reload} />
                    <p>
                      Viewpoint: <Value>{photo.viewpointName}</Value><br />
                      Taken: <DateValue value={photo.takenAt} /><br />
                      By: <Value>{photo.takenBy}</Value>
                    </p>
                    {photo.isBaseline === true && <p><StatusBadge>Baseline photo</StatusBadge></p>}
                    {photo.isTest === true && <p><strong className="test-tag">TEST ENTRY</strong></p>}
                    <button type="button" onClick={() => setOpenId(photo.photoId)}>Open large photo</button>
                  </li>
                ))}
              </ul>
              <div className="pager">
                <span>{total.toLocaleString('en-IN')} photos</span>
                <button type="button" disabled={paging.page <= 1} onClick={() => paging.setPage(paging.page - 1)}>Previous</button>
                <span>Page {paging.page}</span>
                <button type="button" disabled={paging.page * paging.pageSize >= total} onClick={() => paging.setPage(paging.page + 1)}>Next</button>
              </div>
            </>
          )
        }}
      </Loaded>
    </Section>
  )
}

const reportColumns = [
  { key: 'weekEnding', header: 'Week ending', render: (row) => <DayValue value={row.weekEnding} /> },
  { key: 'reviewState', header: 'Review', render: (row) => <><ReportBadge state={row.reviewState} />{row.reviewReason && <small className="road-identity">Reason: {row.reviewReason}</small>}</> },
  { key: 'stage', header: 'Stage', render: (row) => <Value>{row.stage}</Value> },
  { key: 'progress', header: 'Progress', render: (row) => (Number.isFinite(row.progressPercent) ? `${row.progressPercent}%` : <Value />) },
  { key: 'expenditure', header: 'Expenditure', render: (row) => <Rupees value={row.expenditureRupees} /> },
  { key: 'workDone', header: 'Work done', render: (row) => <Value>{row.workDone ?? (row.noChangeReason && `No change: ${row.noChangeReason}`)}</Value> },
  { key: 'nextAction', header: 'Next action', render: (row) => <Value>{row.nextAction}</Value> },
  { key: 'by', header: 'Sent by', render: (row) => <><Value>{row.submittedBy}</Value><small className="road-identity"><DateValue value={row.submittedAt} /></small></> },
]

export function ReportsSection({ path }) {
  const paging = usePaging('reports')
  const request = useApi(`${path}/reports?${paging.query}`, isPage)
  return (
    <Section id="reports" title="Weekly reports">
      <Loaded request={request} isEmpty={noRows}>
        {() => <RecordList caption="Weekly reports" columns={reportColumns} request={request} paging={paging} />}
      </Loaded>
    </Section>
  )
}

function AiResult({ item }) {
  if (item.state === 'baseline') return <StatusBadge>Baseline saved</StatusBadge>
  if (item.state === 'pending') return <StatusBadge>Waiting for the AI check</StatusBadge>
  if (item.state === 'retrying') return <StatusBadge>AI check is being tried again</StatusBadge>
  if (item.state === 'failed') return <StatusBadge tone="warning">AI check failed</StatusBadge>
  return (
    <>
      <StatusBadge tone={item.result === 'possible_damage' ? 'warning' : 'neutral'}>{AI_RESULTS[item.result] ?? <Value>{item.result}</Value>}</StatusBadge>
      <p>Reason: <AiText>{item.reason}</AiText></p>
    </>
  )
}

// The AI result and the human decision always stand side by side. Neither replaces the other.
export function AiSection({ path, workId }) {
  const paging = usePaging('ai')
  const request = useApi(`${path}/ai-results?${paging.query}`, isPage)
  useLive('work', workId, request.refresh)
  const columns = [
    { key: 'photos', header: 'Photos compared', render: (row) => (
      <>
        <Link to={`/comparisons/${encodeURIComponent(row.comparisonId)}`}><Value>{row.viewpointName}</Value></Link>
        <small className="road-identity"><DateValue value={row.earlierTakenAt} /> and <DateValue value={row.laterTakenAt} /></small>
      </>
    ) },
    { key: 'ai', header: 'AI result', render: (row) => <AiResult item={row} /> },
    { key: 'human', header: 'Engineer’s decision', render: (row) => (row.humanDecision ? (
      <>
        <strong><Value>{DECISIONS[row.humanDecision.decision] ?? row.humanDecision.decision}</Value></strong>
        <p><Value>{row.humanDecision.note}</Value></p>
        <small><Value>{row.humanDecision.decidedBy}</Value>, <DateValue value={row.humanDecision.decidedAt} /></small>
      </>
    ) : <Value />) },
  ]
  return (
    <Section id="ai" title="AI results and human decisions">
      <p className="intro">The AI only gives advice. It never changes progress or payment.</p>
      <Loaded request={request} isEmpty={noRows}>
        {() => <RecordList caption="AI results and human decisions" columns={columns} request={request} paging={paging} />}
      </Loaded>
    </Section>
  )
}

const historyColumns = [
  { key: 'happenedAt', header: 'Date', render: (row) => <DateValue value={row.happenedAt} /> },
  { key: 'title', header: 'What happened', render: (row) => <Value>{row.title}</Value> },
  { key: 'details', header: 'Details', render: (row) => <Value>{row.details}</Value> },
  { key: 'by', header: 'By', render: (row) => <Value>{row.changedBy}</Value> },
]

export function HistorySection({ path }) {
  const paging = usePaging('history')
  const request = useApi(`${path}/history?${paging.query}`, isPage)
  return (
    <Section id="history" title="History">
      <p className="intro">Newest first. Entries are only added, never edited or removed. A correction is a new entry.</p>
      <Loaded request={request} isEmpty={noRows}>
        {() => <RecordList caption="History" columns={historyColumns} request={request} paging={paging} />}
      </Loaded>
    </Section>
  )
}
