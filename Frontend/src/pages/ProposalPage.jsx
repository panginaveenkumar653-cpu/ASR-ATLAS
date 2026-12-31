import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { isProposal } from '../api/checks.js'
import { apiPost } from '../api/client.js'
import { useApi } from '../api/useApi.js'
import ProposalBadge from '../components/ProposalBadge.jsx'
import { ErrorState, Loading } from '../components/States.jsx'
import Value, { Coordinates, DateValue, Details } from '../components/Value.jsx'

export default function ProposalPage() {
  const { id } = useParams()
  const request = useApi(`/habitation-proposals/${encodeURIComponent(id)}`, isProposal)
  return (
    <>
      <p><Link to="/proposals">← All proposals</Link></p>
      {request.status === 'loading' && <Loading label="Loading proposal" />}
      {request.status === 'error' && <ErrorState error={request.error} onRetry={request.reload} />}
      {request.status === 'ready' && <Proposal proposal={request.data} onDecided={request.reload} />}
    </>
  )
}

function Proposal({ proposal, onDecided }) {
  const pending = proposal.status === 'pending'
  return (
    <>
      <h1><Value>{proposal.name}</Value></h1>
      <p><ProposalBadge status={proposal.status} /></p>
      {pending && <p>This is not an official habitation yet. It is not included in any count or map.</p>}
      <Details items={[
        ['Gram panchayat', <Value>{proposal.gp}</Value>],
        ['Mandal', <Value>{proposal.mandal}</Value>],
        ['Location', <Coordinates location={proposal} />],
        ['Households', <Value>{proposal.households}</Value>],
        ['Note', <Value>{proposal.note}</Value>],
        ['Sent by', <Value>{proposal.submittedBy}</Value>],
        ['Sent on', <DateValue value={proposal.submittedAt} />],
        ...(pending ? [] : [
          ['Decided by', <Value>{proposal.decidedBy}</Value>],
          ['Decided on', <DateValue value={proposal.decidedAt} />],
          ['Reason', <Value>{proposal.decisionReason}</Value>],
        ]),
      ]} />
      {proposal.status === 'approved' && proposal.stableId && <p><Link to={`/villages/${encodeURIComponent(proposal.stableId)}`}>Open village page</Link></p>}
      {/* canDecide only shows the form. The server must check the role again. */}
      {pending && proposal.canDecide === true && <Decision proposal={proposal} onDecided={onDecided} />}
    </>
  )
}

function Decision({ proposal, onDecided }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const ready = reason.trim() !== '' && !busy

  async function decide(decision) {
    setBusy(true)
    setError(null)
    try {
      await apiPost(`/habitation-proposals/${encodeURIComponent(proposal.proposalId)}/decision`, { decision, reason: reason.trim() })
      onDecided()
    } catch (failure) {
      setError(failure)
      setBusy(false)
    }
  }

  return (
    <section className="form">
      <h2>Officer decision</h2>
      <label className="field">
        Reason (needed for both choices)
        <textarea rows={3} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      {error && <ErrorState error={error} />}
      <p className="actions">
        <button type="button" className="primary" disabled={!ready} onClick={() => decide('approved')}>Approve</button>
        <button type="button" disabled={!ready} onClick={() => decide('rejected')}>Reject</button>
      </p>
    </section>
  )
}
