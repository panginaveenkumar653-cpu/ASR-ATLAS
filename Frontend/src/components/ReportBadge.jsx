import StatusBadge from './StatusBadge.jsx'
import Value from './Value.jsx'

// The server decides the state. The phone's clock is never used to call a report late.
const STATES = {
  due: ['neutral', 'Report due'],
  overdue: ['warning', 'Overdue'],
  submitted: ['neutral', 'Sent, waiting for review'],
  returned: ['warning', 'Returned for correction'],
  accepted: ['ok', 'Accepted'],
}

export default function ReportBadge({ state }) {
  const [tone, label] = STATES[state] ?? []
  return label ? <StatusBadge tone={tone}>{label}</StatusBadge> : <Value>{state}</Value>
}
