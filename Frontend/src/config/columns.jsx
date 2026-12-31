// Which columns each kind of record shows. Field names match docs/API_CONTRACT_PHASE1.md.
import { Link } from 'react-router'
import AccessBadge from '../components/AccessBadge.jsx'
import EvidenceFlags from '../components/EvidenceFlags.jsx'
import ProposalBadge from '../components/ProposalBadge.jsx'
import AssignmentTarget from '../components/AssignmentTarget.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import ReportBadge from '../components/ReportBadge.jsx'
import Value, { DateValue, DayValue, RecordName, Rupees, Villages } from '../components/Value.jsx'
import { gapInDays } from '../compare/words.js'
import { Person } from '../work/parts.jsx'
import { areasText, roleLabel } from './roles.js'

const field = (key, header) => ({ key, header, render: (row) => <Value>{row[key]}</Value> })

const id = field('stableId', 'ID')
const originalId = field('originalId', 'Original ID')
const stableId = field('stableId', 'Stable ID')
const type = field('type', 'Type')
const mandal = field('mandal', 'Mandal')
const name = { key: 'name', header: 'Name', render: (row) => <RecordName row={row} /> }
const villages = { key: 'villages', header: 'Village', render: (row) => <Villages names={row.villages} /> }

const villageLink = {
  key: 'name',
  header: 'Name',
  render: (row) => <Link to={`/villages/${encodeURIComponent(row.stableId)}`}><RecordName row={row} /></Link>,
}
const workLink = {
  key: 'name',
  header: 'Name',
  render: (row) => <Link to={`/works/${encodeURIComponent(row.stableId)}`}><RecordName row={row} /></Link>,
}
const access = { key: 'accessStatus', header: 'Road access', render: (row) => <AccessBadge value={row.accessStatus} /> }
const yesNo = (key, header) => ({
  key,
  header,
  render: (row) => (typeof row[key] === 'boolean' ? (row[key] ? 'Yes' : 'No') : <Value />),
})
// Text, so 2025 is not written as 2,025.
const year = { key: 'year', header: 'Year', render: (row) => <Value>{row.year && String(row.year)}</Value> }
const onMap = yesNo('isMapped', 'On the map')

export const habitationColumns = [id, villageLink, field('gp', 'Gram panchayat'), mandal, access]
export const atlasHabitationColumns = [
  ...habitationColumns, field('doliStatus', 'Doli status'),
  yesNo('noLinkedWork', 'No linked work'), yesNo('noRoadWork', 'No road work'), onMap,
]
export const atlasWorkColumns = [
  id, workLink, type, villages, mandal, field('status', 'Status'), field('department', 'Department'),
  field('grant', 'Grant'), year, field('contractor', 'Contractor'), field('officer', 'Officer'), onMap,
]
export const proposalColumns = [
  { key: 'name', header: 'Proposed name', render: (row) => <Link to={`/proposals/${encodeURIComponent(row.proposalId)}`}><Value>{row.name}</Value></Link> },
  field('gp', 'Gram panchayat'), mandal,
  { key: 'status', header: 'Decision', render: (row) => <ProposalBadge status={row.status} /> },
  { key: 'submittedAt', header: 'Sent on', render: (row) => <DateValue value={row.submittedAt} /> },
]
export const recordColumns = [id, name, type, villages, mandal, field('status', 'Status')]
export const repeatedIdColumns = [originalId, stableId, name, type, villages, mandal]
export const identicalLineColumns = [field('lineGroupId', 'Same-line group'), id, name, type, villages, mandal]
export const roadColumns = [id, name, type, villages, mandal]
export const fieldNoteColumns = [
  id,
  name,
  { key: 'originalNote', header: 'Original note', render: (row) => <span className="note"><Value>{row.originalNote}</Value></span> },
  field('fieldName', 'Field'),
  field('extractedValue', 'Extracted value'),
  { key: 'check', header: 'Check', render: () => <StatusBadge tone="warning">Needs checking</StatusBadge> },
]
export const unmatchedWorkColumns = [
  id, name, type, field('department', 'Department'), field('recordedVillage', 'Village as written'), mandal,
]
export const myWorkColumns = [
  id, workLink, type, villages, mandal, field('status', 'Work status'),
  { key: 'nextDueDate', header: 'Next due date', render: (row) => <DayValue value={row.nextDueDate} /> },
  { key: 'reportState', header: 'Report', render: (row) => <ReportBadge state={row.reportState} /> },
]
export const staffColumns = [
  { key: 'name', header: 'Name', render: (row) => <Link to={`/staff/${encodeURIComponent(row.userId)}`}><Value>{row.name}</Value></Link> },
  { key: 'role', header: 'Role', render: (row) => <Value>{roleLabel(row.role)}</Value> },
  { key: 'areas', header: 'Areas', render: (row) => <Value>{areasText(row)}</Value> },
  field('workCount', 'Assigned works'),
]
export const historyColumns = [
  { key: 'happenedAt', header: 'Date', render: (row) => <DateValue value={row.happenedAt} /> },
  { key: 'action', header: 'Change', render: (row) => <Value>{{ assigned: 'Assigned', ended: 'Ended' }[row.action] ?? row.action}</Value> },
  { key: 'target', header: 'Area or work', render: (row) => <AssignmentTarget item={row} /> },
  field('changedBy', 'Changed by'), field('reason', 'Reason'),
]
export const reviewColumns = [
  { key: 'work', header: 'Work', render: (row) => <Link to={`/reviews/${encodeURIComponent(row.reportId)}`}><RecordName row={row.work} /></Link> },
  field('viewpointName', 'Viewpoint'),
  { key: 'recordedAt', header: 'Recorded on phone', render: (row) => <DateValue value={row.recordedAt} /> },
  field('submittedBy', 'Sent by'),
  { key: 'flags', header: 'Check first', render: (row) => <EvidenceFlags report={row} /> },
]

// Age is counted to the server's time (asOf), because a phone's clock can be wrong.
function EvidenceAge({ takenAt, asOf }) {
  const days = gapInDays(takenAt, asOf)
  if (days === null) return <Value />
  const age = days < 0 ? 'Date is in the future, check it' : days === 0 ? 'Today' : `${days.toLocaleString('en-IN')} ${days === 1 ? 'day' : 'days'} old`
  return <>{age} <small className="road-identity"><DateValue value={takenAt} /></small></>
}

export const queueColumns = ({ isBills, asOf }) => [
  { key: 'work', header: 'Work', render: ({ work }) => <Link to={`/works/${encodeURIComponent(work.stableId)}`}><RecordName row={work} /></Link> },
  { key: 'id', header: 'ID', render: ({ work }) => <Value>{work.stableId}</Value> },
  { key: 'mandal', header: 'Mandal', render: ({ work }) => <Value>{work.mandal}</Value> },
  ...(isBills ? [
    field('billNumber', 'Bill'),
    { key: 'pendingRupees', header: 'Pending amount', render: (row) => <Rupees value={row.pendingRupees} /> },
  ] : []),
  { key: 'responsible', header: 'Responsible', render: (row) => <Person person={row.responsible} /> },
  field('nextAction', 'Next action'),
  { key: 'dueDate', header: 'Due date', render: (row) => <><DayValue value={row.dueDate} />{row.isOverdue === true && <> <StatusBadge tone="warning">Overdue</StatusBadge></>}</> },
  { key: 'latestEvidenceAt', header: 'Latest photo', render: (row) => <EvidenceAge takenAt={row.latestEvidenceAt} asOf={asOf} /> },
]
