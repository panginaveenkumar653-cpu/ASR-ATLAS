import { Link } from 'react-router'
import { LongList } from '../../components/Section'
import Value, { DateText } from '../../components/Value'
import { stretchText, type Damage } from './model'

/** On the road's work file. */
export default function OpenDamage({ records }: { records: readonly Damage[] }) {
  if (records.length === 0) return <p>No open damage is recorded on this road.</p>
  return (
    <LongList label="Open road damage" items={records} first={5} keyOf={({ id }) => id} render={(record) => (
      <>
        <p><strong><Value>{record.description}</Value></strong> · {record.state}{record.isOverdue && ' · Overdue'}</p>
        <p className="text-sm">Stretch: <Value>{stretchText(record)}</Value> · Passability: <Value>{record.passability}</Value> · Owner: <Value>{record.owner?.name}</Value> · Deadline: <DateText value={record.deadline} /></p>
        <Link className="text-sm print:hidden" to={`/damage?id=${encodeURIComponent(record.id)}`}>Open this damage record</Link>
      </>
    )} />
  )
}
