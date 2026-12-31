import { useState } from 'react'
import { NavLink, useParams } from 'react-router'
import { isPage, isSummary } from '../api/checks.js'
import { describeError } from '../api/errors.js'
import { useApi } from '../api/useApi.js'
import ConfirmVillage from '../components/ConfirmVillage.jsx'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import Value from '../components/Value.jsx'
import { QUALITY_ISSUES } from '../config/quality.js'
import NotFoundPage from './NotFoundPage.jsx'

export default function DataQualityPage() {
  const { key } = useParams()
  const issue = QUALITY_ISSUES.find((item) => item.key === key)
  const summary = useApi('/data-quality', isSummary)
  const countFor = (issueKey) => summary.data?.items.find((item) => item.key === issueKey)?.count

  if (!issue) return <NotFoundPage />
  return (
    <>
      <h1>Data quality</h1>
      <nav className="tabs" aria-label="Data quality checks">
        {QUALITY_ISSUES.map((item) => (
          <NavLink key={item.key} to={`/data-quality/${item.key}`}>
            {item.label}
            <span className="tab-count">
              {summary.status === 'ready' && <Value>{countFor(item.key)}</Value>}
              {summary.status === 'loading' && 'Loading…'}
              {summary.status === 'error' && 'Not available'}
            </span>
          </NavLink>
        ))}
      </nav>
      {summary.status === 'error' && (
        <p className="notice notice-warning" role="alert">
          Totals not available. {describeError(summary.error).message}{' '}
          <button type="button" onClick={summary.reload}>Try again</button>
        </p>
      )}
      <Issue key={issue.key} issue={issue} count={countFor(issue.key)} reloadSummary={summary.reload} />
    </>
  )
}

function Issue({ issue, count, reloadSummary }) {
  const paging = usePaging()
  const request = useApi(`/data-quality/${issue.key}/rows?${paging.query}`, isPage)
  const [saved, setSaved] = useState(null)

  function handleConfirmed(message) {
    setSaved(message)
    request.reload()
    reloadSummary()
  }

  const columns = issue.key !== 'unmatched-works' ? issue.columns : [
    ...issue.columns,
    {
      key: 'suggestion',
      header: 'Suggested nearest village',
      render: (row) => <ConfirmVillage row={row} onConfirmed={handleConfirmed} />,
    },
  ]

  return (
    <section aria-labelledby="issue-title">
      <h2 id="issue-title">{issue.label}</h2>
      <p className="intro">{issue.help}</p>
      <p>
        Expected from Excel: <strong>{issue.expected === null ? 'No reference figure supplied' : <Value>{issue.expected}</Value>}</strong>
        {' · '}Found by the server: <strong>{count === undefined ? 'Not available' : <Value>{count}</Value>}</strong>
      </p>
      {saved && <p className="notice" role="status">✓ {saved}</p>}
      <RecordList caption={issue.label} columns={columns} request={request} paging={paging} summaryCount={count} />
    </section>
  )
}
