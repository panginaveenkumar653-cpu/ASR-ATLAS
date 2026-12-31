import { useState } from 'react'
import ActionForm from '../../components/ActionForm'
import { ConflictNote, PagedList, usePagedList } from '../../components/PagedList'
import { Facts } from '../../components/Section'
import Value, { DateText, Distance } from '../../components/Value'
import { useUrlState } from '../../lib/useUrlState'
import { useUser } from '../auth/AuthProvider'
import { isFieldStaff } from '../auth/roles'
import { PROPOSAL_STATES, proposalSchema, spotText, type Proposal } from './model'
import ProposalForm from './ProposalForm'

const REFRESH = [['proposals'], ['atlas'], ['habitation'], ['dashboard'], ['quality'], ['filters']]

export default function ProposalsPage() {
  const { user } = useUser()
  const [params, setParams] = useUrlState()
  const state = PROPOSAL_STATES.find((each) => each === params.get('state')) ?? null
  const result = usePagedList(['proposals', state], `/proposals${state ? `?state=${state}` : ''}`, proposalSchema)
  const [isAdding, setIsAdding] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [hasConflict, setHasConflict] = useState(false)
  return (
    <>
      <title>Proposals · ASR ATLAS</title>
      <h1>Missing habitation proposals</h1>
      <p className="mb-3">A proposal is not in any official count until an officer approves it.</p>
      {isFieldStaff(user.role) && !isAdding && <p className="mb-3"><button type="button" className="btn-primary" onClick={() => { setIsAdding(true); setIsSaved(false) }}>Propose a habitation</button></p>}
      {isSaved && <p role="status" className="mb-2 font-medium">Proposal saved. It now waits for an officer.</p>}
      {isAdding && <ProposalForm onClose={() => setIsAdding(false)} onSaved={() => { setIsAdding(false); setIsSaved(true) }} />}
      {hasConflict && <ConflictNote onClose={() => setHasConflict(false)} />}
      <div className="flex max-w-xs items-center gap-2"><label htmlFor="list-state">Show</label>
        <select id="list-state" className="field" value={state ?? ''} onChange={({ target }) => { const next = new URLSearchParams(params); if (target.value) next.set('state', target.value); else next.delete('state'); setParams(next) }}>
          <option value="">All</option>{PROPOSAL_STATES.map((each) => <option key={each} value={each}>{each}</option>)}
        </select>
      </div>
      <PagedList result={result} label="Proposals" empty="No proposal matches this choice." render={(proposal) => <ProposalRow proposal={proposal} onConflict={() => setHasConflict(true)} />} />
    </>
  )
}

function ProposalRow({ proposal, onConflict }: { proposal: Proposal; onConflict: () => void }) {
  const { id, name, gp, mandal, households, reason, state, location, proposedBy, proposedAt, differentFrom, differentReason, decision, canDecide } = proposal
  const path = `/proposals/${encodeURIComponent(id)}/decision`
  const form = (word: 'approve' | 'reject', label: string, text: string) => (
    <ActionForm path={path} refresh={REFRESH} openLabel={label} saveLabel={label} fields={[{ name: 'note', label: 'Note', kind: 'long' }]} toBody={({ note }) => ({ decision: word, note })}
      confirm={{ title: `${label} ${name ?? 'this proposal'}?`, text: () => text }} onConflict={onConflict} />
  )
  return (
    <>
      <h2 className="break-words"><Value>{name}</Value></h2>
      <p className="font-medium">{state === 'Waiting' ? 'Waiting for an officer. Not in official counts.' : state === 'Rejected' ? 'Rejected. Not in official counts.' : 'Approved'}</p>
      <Facts items={[
        ['GP', <Value>{gp}</Value>], ['Mandal', <Value>{mandal}</Value>], ['Households', <Value>{households}</Value>],
        ['Location', location ? <>{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)} ({spotText(location)})</> : <Value>{null}</Value>],
        ['Proposed by', <Value>{proposedBy}</Value>], ['On', <DateText value={proposedAt} withTime />],
      ]} />
      <p className="break-words">Reason: <Value>{reason}</Value></p>
      {differentFrom.length > 0 && (
        <div className="mt-1 border-l-4 border-line pl-3 text-sm">
          <p>Called a different place from:</p>
          <ul>{differentFrom.map((other) => <li key={`${other.kind}:${other.id}`}><strong><Value>{other.name}</Value></strong>, <Distance metres={other.distanceMetres} /> away, <Value>{other.gp}</Value> GP{other.kind === 'proposal' && ' (a proposal)'}</li>)}</ul>
          <p className="break-words">Because: <Value>{differentReason}</Value></p>
        </div>
      )}
      {decision && <p className="mt-1 break-words"><strong>{state}</strong> by <Value>{decision.decidedBy}</Value>, <DateText value={decision.decidedAt} withTime />. Note: <Value>{decision.note}</Value></p>}
      {state === 'Waiting' && canDecide && (
        <div className="flex flex-wrap gap-x-2">
          {form('approve', 'Approve', 'It becomes an official habitation and is added to the counts.')}
          {form('reject', 'Reject', 'It stays out of the counts. The proposal and your note are kept.')}
        </div>
      )}
    </>
  )
}
