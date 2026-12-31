import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { isReview } from '../api/checks.js'
import { apiPost } from '../api/client.js'
import { describeError } from '../api/errors.js'
import { useApi } from '../api/useApi.js'
import EvidenceFlags from '../components/EvidenceFlags.jsx'
import ReportBadge from '../components/ReportBadge.jsx'
import { ErrorState, Loading } from '../components/States.jsx'
import Value, { Coordinates, DateValue, DayValue, Details, RecordName, Rupees } from '../components/Value.jsx'
import Comparison from '../compare/Comparison.jsx'
import { Photo } from '../work/EvidenceSections.jsx'

export default function ReviewPage() {
  const path = `/reviews/${encodeURIComponent(useParams().id)}`
  const request = useApi(path, isReview)
  return (
    <>
      <p><Link to="/reviews">← Reports to review</Link></p>
      {request.status === 'loading' && <Loading label="Loading report" />}
      {request.status === 'error' && <ErrorState error={request.error} onRetry={request.reload} />}
      {request.status === 'ready' && <Review report={request.data} path={path} onReload={request.reload} />}
    </>
  )
}

const metres = (value) => (Number.isFinite(value) ? `${Math.round(value).toLocaleString('en-IN')} m` : <Value />)

function Review({ report, path, onReload }) {
  const { work, photo, location } = report
  return (
    <>
      <h1><RecordName row={work} /></h1>
      <p><ReportBadge state={report.reviewState} /></p>
      <p>Check first: <EvidenceFlags report={{ ...report, hasPhoto: Boolean(photo) }} /></p>
      <p><Link to={`/works/${encodeURIComponent(work.stableId)}`}>Open the work file</Link></p>

      {report.comparisonId ? <Comparison id={report.comparisonId} /> : <PlainPhotos report={report} onReload={onReload} />}

      <h2>Where and when</h2>
      <Details items={[
        ['Viewpoint', <Value>{report.viewpointName}</Value>],
        ['Time on the phone', <DateValue value={report.recordedAt} />],
        ['Received by the server', <DateValue value={report.receivedAt} />],
        ['GPS position', <Coordinates location={location} />],
        ['GPS accuracy', metres(location?.accuracyMetres)],
        ['Distance from the work', metres(report.distanceMetres)],
        ['Sent by', <Value>{report.submittedBy}</Value>],
      ]} />

      <h2>What the engineer reported</h2>
      <Details items={[
        ['Stage', <Value>{report.stage}</Value>],
        ['Progress', Number.isFinite(report.progressPercent) ? `${report.progressPercent}%` : <Value />],
        ['Expenditure', <Rupees value={report.expenditureRupees} />],
        ['Work done', <Value>{report.workDone}</Value>],
        ['Reason nothing changed', <Value>{report.noChangeReason}</Value>],
        ['Bottleneck', <Value>{report.bottleneck}</Value>],
        ['Next action', <Value>{report.nextAction}</Value>],
        ['Quantities', report.quantities?.length
          ? <ul>{report.quantities.map((row, index) => <li key={index}>{row.item}: {row.quantity} {row.unit}</li>)}</ul> : <Value />],
      ]} />

      {report.reviewState === 'returned' && (
        <Details items={[['Returned because', <Value>{report.reviewReason}</Value>], ['Send again by', <DayValue value={report.reviewDeadline} />]]} />
      )}
      {/* canReview only shows the form. The server must check the role and area again. */}
      {report.canReview === true && report.reviewState === 'submitted' && <ReviewForm path={path} onReviewed={onReload} />}
    </>
  )
}

// Used until the server has made a comparison for this report.
function PlainPhotos({ report, onReload }) {
  const { photo, previousPhoto } = report
  return (
    <>
      <h2>Photos from this viewpoint</h2>
      <div className="photo-pair">
        <figure>
          <figcaption>This report: <DateValue value={report.recordedAt} />{report.isBaseline === true && ' (baseline)'}</figcaption>
          {photo ? <Photo url={photo.url} alt="Photo in this report" onReload={onReload} /> : <p>No photo sent.</p>}
        </figure>
        <figure>
          <figcaption>Earlier photo: <DateValue value={previousPhoto?.takenAt} /></figcaption>
          {previousPhoto ? <Photo url={previousPhoto.url} alt="Earlier photo from the same viewpoint" onReload={onReload} /> : <p>None from this viewpoint.</p>}
        </figure>
      </div>
    </>
  )
}

function ReviewForm({ path, onReviewed }) {
  const [decision, setDecision] = useState('')
  const [reason, setReason] = useState('')
  const [deadline, setDeadline] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const ready = decision === 'accepted' || (decision === 'returned' && reason.trim() && deadline)

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const details = decision === 'returned' ? { reason: reason.trim(), deadline } : { reason: null, deadline: null }
    try {
      await apiPost(path, { decision, ...details })
      onReviewed()
    } catch (failure) {
      setError(failure)
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={save}>
      <h2>Your decision on this report</h2>
      <fieldset>
        <legend>Choose one</legend>
        <label className="check"><input type="radio" name="decision" checked={decision === 'accepted'} onChange={() => setDecision('accepted')} /> Accept this report</label>
        <label className="check"><input type="radio" name="decision" checked={decision === 'returned'} onChange={() => setDecision('returned')} /> Return it for a new live photo</label>
      </fieldset>
      {decision === 'returned' && (
        <>
          <label className="field">
            Reason the engineer will see
            <textarea rows={3} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <label className="field">
            Send again by
            <input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
          </label>
        </>
      )}
      {error && <p className="inline-error" role="alert">Not saved. {describeError(error).title}. {describeError(error).message}</p>}
      <button type="submit" className="primary" disabled={!ready || busy}>{busy ? 'Saving…' : 'Save decision'}</button>
    </form>
  )
}
