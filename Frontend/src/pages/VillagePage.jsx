import { Link, useParams } from 'react-router'
import { isVillage } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import AccessBadge from '../components/AccessBadge.jsx'
import { ErrorState, Loading } from '../components/States.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Value, { Coordinates, Details, RecordName, Rupees } from '../components/Value.jsx'
import VillageSearch from '../components/VillageSearch.jsx'

export default function VillagePage() {
  const { id } = useParams()
  const request = useApi(`/villages/${encodeURIComponent(id)}`, isVillage)
  return (
    <>
      <p><Link to="/atlas">← Back to atlas</Link></p>
      <VillageSearch key={id} />
      {request.status === 'loading' && <Loading label="Loading village" />}
      {request.status === 'error' && <ErrorState error={request.error} onRetry={request.reload} />}
      {request.status === 'ready' && <Village village={request.data} />}
    </>
  )
}

function Flag({ value }) {
  if (typeof value !== 'boolean') return <Value />
  return value ? <StatusBadge tone="warning">Yes</StatusBadge> : <StatusBadge>No</StatusBadge>
}

function Village({ village }) {
  const { location } = village
  const hasPoint = Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude)
  return (
    <>
      <h1><RecordName row={village} /></h1>
      <Details items={[
        ['ID', <Value>{village.stableId}</Value>],
        ['Gram panchayat', <Value>{village.gp}</Value>],
        ['Mandal', <Value>{village.mandal}</Value>],
        ['Location', <><Coordinates location={location} />{hasPoint && <> · <Link to={`/atlas?at=${location.longitude},${location.latitude}`}>Show on map</Link></>}</>],
        ['Households', <Value>{village.households}</Value>],
        ['Road access', <AccessBadge value={village.accessStatus} />],
        ['Doli status', <Value>{village.doliStatus}</Value>],
        ['No linked work', <Flag value={village.noLinkedWork} />],
        ['No road work', <Flag value={village.noRoadWork} />],
        ['Recorded cost, each work counted once', <>
          <Rupees value={village.costRupees} />
          {village.costMissing > 0 && <small> (not recorded for {village.costMissing.toLocaleString('en-IN')})</small>}
        </>],
      ]} />
      <LinkedRecords title="Roads" rows={village.roads} villageId={village.stableId} />
      <LinkedRecords title="Structures" rows={village.structures} villageId={village.stableId} />
      <LinkedRecords title="Other works" rows={village.works} villageId={village.stableId} />
    </>
  )
}

function LinkedRecords({ title, rows, villageId }) {
  return (
    <section>
      <h2>{title} ({rows.length.toLocaleString('en-IN')})</h2>
      {rows.length === 0 ? <p className="state">No linked records.</p> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={title}>
          <table>
            <thead><tr>{['ID', 'Name', 'Type', 'Status', 'Department', 'Cost', 'Shared with'].map((text) => <th key={text} scope="col">{text}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.stableId} className={row.isTest === true ? 'test-row' : undefined}>
                  <td><Value>{row.stableId}</Value></td>
                  <td><Link to={`/works/${encodeURIComponent(row.stableId)}`}><RecordName row={row} /></Link></td>
                  <td><Value>{row.type}</Value></td>
                  <td><Value>{row.status}</Value></td>
                  <td><Value>{row.department}</Value></td>
                  <td><Rupees value={row.costRupees} /></td>
                  <td><SharedWith villages={row.servedVillages} villageId={villageId} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function SharedWith({ villages, villageId }) {
  if (!Array.isArray(villages)) return <Value />
  const others = villages.filter((village) => village.stableId !== villageId)
  if (others.length === 0) return 'This village only'
  return (
    <>
      {others.map((village, index) => (
        <span key={village.stableId}>{index > 0 && ', '}<Link to={`/villages/${encodeURIComponent(village.stableId)}`}><Value>{village.name}</Value></Link></span>
      ))}
      <small className="road-identity">Shared: full cost shown here, counted once in totals.</small>
    </>
  )
}
