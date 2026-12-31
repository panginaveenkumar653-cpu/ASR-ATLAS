import { Link } from 'react-router'
import { useAuth } from '../auth/AuthProvider.jsx'
import ReportBadge from '../components/ReportBadge.jsx'
import Value, { DateValue, DayValue, Details } from '../components/Value.jsx'
import { mayOpen, roleLabel } from '../config/roles.js'
import { CallLink, NotRecorded, Section } from './parts.jsx'

export function OfficersSection({ officers }) {
  const { user } = useAuth()
  return (
    <Section id="officers" title="Officers responsible now">
      {officers.length === 0 && <NotRecorded />}
      {officers.map((person) => (
        <article key={person.userId} className="card person">
          <div>
            <strong>{mayOpen(user.role, 'staff')
              ? <Link to={`/staff/${encodeURIComponent(person.userId)}`}><Value>{person.name}</Value></Link>
              : <Value>{person.name}</Value>}</strong>
            <br /><Value>{person.designation ?? roleLabel(person.role)}</Value>
            <br /><small>Assigned on <DateValue value={person.assignedAt} /></small>
          </div>
          <CallLink phone={person.phone} />
        </article>
      ))}
    </Section>
  )
}

export function DatesSection({ work }) {
  const extensions = work.extensions ?? []
  return (
    <Section id="dates" title="Target dates">
      <Details items={[
        ['Original target date', <DayValue value={work.originalTargetDate} />],
        ['Next report due', <DayValue value={work.nextDueDate} />],
        ['Report', <ReportBadge state={work.reportState} />],
      ]} />
      <h3>Approved extensions</h3>
      {extensions.length === 0 && <NotRecorded />}
      {extensions.map((extension) => (
        <article key={extension.extensionId} className="card">
          <Details items={[
            ['Extended to', <DayValue value={extension.extendedTo} />],
            ['Approved on', <DayValue value={extension.approvedOn} />],
            ['Approved by', <Value>{extension.approvedBy}</Value>],
            ['Order number', <Value>{extension.orderNumber}</Value>],
          ]} />
        </article>
      ))}
    </Section>
  )
}
