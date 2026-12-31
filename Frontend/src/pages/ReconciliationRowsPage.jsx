import { Link, useParams } from 'react-router'
import { isPage, isSummary } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { RECONCILIATION } from '../config/reconciliation.js'
import NotFoundPage from './NotFoundPage.jsx'

export default function ReconciliationRowsPage() {
  const { key } = useParams()
  const group = RECONCILIATION.find((item) => item.key === key)
  return group ? <Rows group={group} /> : <NotFoundPage />
}

function Rows({ group }) {
  const paging = usePaging()
  const summary = useApi('/reconciliation', isSummary)
  const request = useApi(`/reconciliation/${group.key}/rows?${paging.query}`, isPage)
  const summaryCount = summary.data?.items.find((item) => item.key === group.key)?.count
  return (
    <>
      <p><Link to="/reconciliation">← Back to reconciliation</Link></p>
      <h1>{group.label}</h1>
      <RecordList caption={group.label} columns={group.columns} request={request} paging={paging} summaryCount={summaryCount} />
    </>
  )
}
