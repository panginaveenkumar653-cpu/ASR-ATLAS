import { Link } from 'react-router'
import { AccessBadge, StatusBadge } from '../../components/Badge'
import Value from '../../components/Value'
import { titleText, type AtlasRecord } from './model'

const Place = ({ record }: { record: Pick<AtlasRecord, 'gp' | 'mandal'> }) =>
  <><Value>{record.gp}</Value> GP, <Value>{record.mandal}</Value></>

const State = ({ record }: { record: AtlasRecord }) =>
  record.layer === 'habitations' ? <AccessBadge access={record.access} /> : <StatusBadge status={record.status} sourceText={record.sourceStatus} />

/** One record in the list. */
export function RecordRow({ record, isSelected, onSelect }: { record: AtlasRecord; isSelected: boolean; onSelect: () => void }) {
  const hasName = Boolean(record.name?.trim())
  return (
    <button type="button" aria-pressed={isSelected} onClick={onSelect}
      className={`grid w-full justify-items-start gap-1 border-b border-l-4 border-b-line px-3 py-2 text-left hover:bg-ground ${isSelected ? 'border-l-brand bg-ground' : 'border-l-white'}`}>
      <span className={hasName ? 'font-medium' : 'text-muted italic'}>{titleText(record)}</span>
      <small className="text-muted">{hasName && <><Value>{record.type}</Value> · </>}<Place record={record} /></small>
      <State record={record} />
    </button>
  )
}

/** The selected record. */
export function RecordDetail({ record }: { record: AtlasRecord }) {
  const rows = [
    ['ID', <Value>{record.id}</Value>],
    ['Type', <Value>{record.type}</Value>],
    ...(record.layer === 'habitations'
      ? [['Road access', <AccessBadge access={record.access} />] as const]
      : [['Status', <State record={record} />] as const, ['Villages served', <Value>{record.villages?.join(', ')}</Value>] as const]),
    ['Gram panchayat', <Value>{record.gp}</Value>],
    ['Mandal', <Value>{record.mandal}</Value>],
  ] as const
  const link = record.layer === 'habitations' ? `/habitations/${encodeURIComponent(record.id)}` : record.workId && `/works/${encodeURIComponent(record.workId)}`
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-sm text-muted">{label}</dt><dd className="min-w-0 break-words">{value}</dd></div>)}
      </dl>
      {link && <p className="mt-4"><Link className="btn-primary" to={link}>{record.layer === 'habitations' ? 'Open village dashboard' : 'Open work'}</Link></p>}
    </>
  )
}
