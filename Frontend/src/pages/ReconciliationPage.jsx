import { Link } from 'react-router'
import { isSummary } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import { ErrorState, Loading } from '../components/States.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Value from '../components/Value.jsx'
import { RECONCILIATION } from '../config/reconciliation.js'

function Difference({ expected, count }) {
  if (!Number.isInteger(count)) return <StatusBadge>Cannot compare</StatusBadge>
  const difference = count - expected
  if (difference === 0) return <StatusBadge tone="ok">Matches</StatusBadge>
  const size = Math.abs(difference).toLocaleString('en-IN')
  return <StatusBadge tone="warning">{size} {difference > 0 ? 'more' : 'fewer'} than Excel</StatusBadge>
}

export default function ReconciliationPage() {
  const request = useApi('/reconciliation', isSummary)
  return (
    <>
      <h1>Reconciliation</h1>
      <p className="intro">
        Compares the totals in the source Excel with what was imported. Differences are shown as they are.
        Select an imported total to open its records.
      </p>
      {request.status === 'loading' && <Loading label="Loading totals" />}
      {request.status === 'error' && <ErrorState error={request.error} onRetry={request.reload} />}
      {request.status === 'ready' && (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Expected and imported totals">
          <table>
            <thead>
              <tr>
                <th scope="col">Records</th>
                <th scope="col" className="number">Expected (Excel)</th>
                <th scope="col" className="number">Imported</th>
                <th scope="col">Difference</th>
                <th scope="col">Explanation</th>
              </tr>
            </thead>
            <tbody>
              {RECONCILIATION.map(({ key, label, expected }) => {
                const item = request.data.items.find((candidate) => candidate.key === key)
                const count = item?.count
                return (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    <td className="number"><Value>{expected}</Value></td>
                    <td className="number">
                      {Number.isInteger(count)
                        ? <Link className="count" to={`/reconciliation/${key}`} aria-label={`${label}: open ${count} records`}><Value>{count}</Value></Link>
                        : <Value />}
                    </td>
                    <td><Difference expected={expected} count={count} /></td>
                    <td>{count === expected && !item?.explanation ? 'No difference' : <Value>{item?.explanation}</Value>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
