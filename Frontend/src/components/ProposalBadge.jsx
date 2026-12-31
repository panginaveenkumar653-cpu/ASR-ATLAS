import StatusBadge from './StatusBadge.jsx'
import Value from './Value.jsx'

export default function ProposalBadge({ status }) {
  if (status === 'pending') return <StatusBadge tone="warning">Pending officer decision</StatusBadge>
  if (status === 'approved') return <StatusBadge tone="ok">Approved</StatusBadge>
  if (status === 'rejected') return <StatusBadge>Rejected</StatusBadge>
  return <Value>{status}</Value>
}
