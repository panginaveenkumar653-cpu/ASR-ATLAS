import { isComparison } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import { ErrorState, Loading } from '../components/States.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Value, { DateValue } from '../components/Value.jsx'
import { LiveStatus, useLive } from '../live/LiveProvider.jsx'
import { Photo } from '../work/EvidenceSections.jsx'
import AiPanel from './AiPanel.jsx'
import DecisionPanel from './DecisionPanel.jsx'
import PhotoCompare from './PhotoCompare.jsx'
import { checkMessage } from './words.js'

export default function Comparison({ id }) {
  const request = useApi(`/comparisons/${encodeURIComponent(id)}`, isComparison)
  const connected = useLive('comparison', id, request.refresh)
  if (request.status === 'loading') return <Loading label="Loading photo checks" />
  if (request.status === 'error') return <ErrorState error={request.error} onRetry={request.reload} />
  const comparison = request.data
  const { state, earlierPhoto, laterPhoto, checks, ai, inspection } = comparison

  return (
    <section aria-label="Photos and checks">
      <h2>Photos from: <Value>{comparison.viewpointName}</Value></h2>
      <LiveStatus connected={connected} failed={request.refreshFailed} onRefresh={request.refresh} />
      {comparison.isTest === true && <p><strong className="test-tag">TEST ENTRY</strong></p>}

      {checks.map((check, index) => {
        const [title, message] = checkMessage(check)
        return <p key={index} className="notice notice-warning"><strong>! {title}.</strong> {message}</p>
      })}

      {ai?.result === 'possible_damage' && (
        <p className="notice notice-warning">
          <strong>! Possible damage: inspection needed.</strong> Reported progress has not been changed.
          {' '}Inspection requested on: <DateValue value={inspection?.requestedAt} />
        </p>
      )}

      {state === 'baseline' ? (
        <>
          <p><StatusBadge tone="ok">Baseline saved</StatusBadge></p>
          <p>First photo from this viewpoint. Comparison starts with the next one.</p>
          <figure className="photo-large">
            <figcaption>Taken: <DateValue value={laterPhoto.takenAt} /></figcaption>
            <Photo url={laterPhoto.url} alt="Baseline photo" onReload={request.refresh} />
          </figure>
        </>
      ) : (
        <>
          {earlierPhoto
            ? <PhotoCompare earlier={earlierPhoto} later={laterPhoto} onReload={request.refresh} />
            : <p className="notice notice-warning" role="alert">The earlier photo is not recorded, so there is nothing to compare with.</p>}
          <div className="ai-and-human">
            <AiPanel comparison={comparison} />
            <DecisionPanel comparison={comparison} onSaved={request.refresh} />
          </div>
        </>
      )}
    </section>
  )
}
