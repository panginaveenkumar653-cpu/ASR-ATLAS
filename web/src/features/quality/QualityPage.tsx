import { useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import ActionForm, { type FieldSpec } from '../../components/ActionForm'
import { ConflictNote, PagedList, usePagedList } from '../../components/PagedList'
import { Facts } from '../../components/Section'
import Value, { DateText, Distance } from '../../components/Value'
import { formatNumber } from '../../lib/format'
import { useUrlState } from '../../lib/useUrlState'
import ExportButton from '../atlas/ExportButton'
import { titleText } from '../atlas/model'
import { CHECKS, findCheck, itemSchema, type Check, type QualityItem, type QualityRecord } from './model'

const REFRESH = [['quality'], ['work'], ['habitation'], ['atlas'], ['dashboard']]
/** The count on a tab is the total of that tab's own list, so the two cannot differ. */
const useCheck = (name: string) => usePagedList(['quality', name], `/data-quality/${name}`, itemSchema)

export default function QualityPage() {
  const [params, setParams] = useUrlState()
  const check = findCheck(params.get('check'))
  const isDecided = params.get('state') === 'decided'
  const [hasConflict, setHasConflict] = useState(false)
  const open = (name: string, decided = false) => { setHasConflict(false); setParams(new URLSearchParams({ check: name, ...(decided && { state: 'decided' }) })) }
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = CHECKS[(CHECKS.indexOf(check) + step + CHECKS.length) % CHECKS.length]
    if (!next) return
    open(next.name)
    document.getElementById(`tab-${next.name}`)?.focus()
  }
  return (
    <>
      <title>{`${check.label} · Data quality · ASR ATLAS`}</title>
      <h1 className="mb-3">Data quality</h1>
      <div role="tablist" aria-label="Checks" className="mb-3 flex flex-wrap gap-2" onKeyDown={onKeyDown}>
        {CHECKS.map((each) => <Tab key={each.name} check={each} isOpen={each === check} onOpen={() => open(each.name)} />)}
      </div>
      <div role="tabpanel" aria-labelledby={`tab-${check.name}`}>
        <p className="mb-2">{check.help}</p>
        <div role="group" aria-label="Which records" className="flex gap-2">
          <button type="button" className={isDecided ? 'btn' : 'btn-primary'} aria-pressed={!isDecided} onClick={() => open(check.name)}>To decide</button>
          <button type="button" className={isDecided ? 'btn-primary' : 'btn'} aria-pressed={isDecided} onClick={() => open(check.name, true)}>Decided</button>
        </div>
        {hasConflict && <ConflictNote onClose={() => setHasConflict(false)} />}
        {isDecided ? <Decided key={check.name} check={check} /> : <Waiting key={check.name} check={check} onConflict={() => setHasConflict(true)} />}
      </div>
    </>
  )
}

function Tab({ check, isOpen, onOpen }: { check: Check; isOpen: boolean; onOpen: () => void }) {
  const { total, error } = useCheck(check.name)
  return (
    <button type="button" role="tab" id={`tab-${check.name}`} aria-selected={isOpen} tabIndex={isOpen ? 0 : -1} onClick={onOpen}
      className={`min-h-11 rounded border px-3 text-left ${isOpen ? 'border-brand bg-brand font-semibold text-white' : 'border-field bg-white hover:bg-ground'}`}>
      {check.label}: {total !== null ? <span className="tabular-nums">{formatNumber(total)}</span> : error ? 'count not available' : '…'}
    </button>
  )
}

function Waiting({ check, onConflict }: { check: Check; onConflict: () => void }) {
  const result = useCheck(check.name)
  const query = `check=${check.name}`
  return <PagedList result={result} label={check.label} empty="Nothing is left to decide here." actions={result.total !== null && <ExportButton query={query} total={result.total} />} render={(item) => <ItemRow check={check} item={item} onConflict={onConflict} />} />
}
function Decided({ check }: { check: Check }) {
  const result = usePagedList(['quality', check.name, 'decided'], `/data-quality/${check.name}?state=decided`, itemSchema)
  return <PagedList result={result} label={`${check.label}, decided`} empty="No decision is recorded here yet." actions={result.total !== null && <ExportButton query={`check=${check.name}&state=decided`} total={result.total} />} render={(item) => <ItemRow check={check} item={item} />} />
}

function RecordLine({ record }: { record: QualityRecord }) {
  const title = titleText(record)
  const to = record.workId ? `/works/${encodeURIComponent(record.workId)}` : record.layer === 'habitations' ? `/habitations/${encodeURIComponent(record.id)}` : null
  return (
    <div className="min-w-0">
      <p className="font-medium break-words">{to ? <Link to={to}>{title}</Link> : title}</p>
      <Facts items={[
        ['ID', record.id], ['Type', <Value>{record.type}</Value>], ['Village', <Value>{record.villages?.join(', ')}</Value>], ['GP', <Value>{record.gp}</Value>], ['Mandal', <Value>{record.mandal}</Value>],
        ...(record.lengthMetres !== undefined ? [['Length', <Distance metres={record.lengthMetres} />] as const] : []),
      ]} />
    </div>
  )
}

/** Without onConflict it is only for reading. */
function ItemRow({ check, item, onConflict }: { check: Check; item: QualityItem; onConflict?: () => void }) {
  const { records, label, oldValue, noteText, suggestion, history, canDecide } = item
  return (
    <div className="grid grid-cols-1 gap-2">
      {check.name === 'repeated-ids' && <p>Repeated ID: <strong><Value>{label}</Value></strong></p>}
      {records.map((record, index) => <RecordLine key={`${record.id}-${index}`} record={record} />)}
      {check.name === 'note-values' && <><p><Value>{label}</Value>: <strong><Value>{oldValue}</Value></strong></p><blockquote className="border-l-4 border-line pl-3 break-words whitespace-pre-wrap">Note: <Value>{noteText}</Value></blockquote></>}
      {check.name === 'unmatched-works' && (suggestion
        ? <p>Nearest village: <strong><Value>{suggestion.name}</Value></strong>, <Distance metres={suggestion.distanceMetres} /> away · <Value>{suggestion.gp}</Value> GP, <Value>{suggestion.mandal}</Value> mandal. Suggested only, not linked.</p>
        : <p>No nearby village is suggested.</p>)}
      {history.length > 0 && (
        <ol aria-label="Decisions" className="grid gap-1 text-sm">
          {history.map((row) => (
            <li key={row.id} className="border-l-4 border-line pl-3 break-words"><strong>{check[row.decision] ?? row.decision}</strong> by <Value>{row.user}</Value>, <DateText value={row.at} withTime />. Old value: <Value>{row.oldValue}</Value>. New value: <Value>{row.newValue}</Value>. Reason: <Value>{row.reason}</Value></li>
          ))}
        </ol>
      )}
      {onConflict && canDecide && <Choices check={check} item={item} onConflict={onConflict} />}
    </div>
  )
}

const REASON: FieldSpec = { name: 'reason', label: 'Reason', kind: 'long' }

function Choices({ check, item: { id, records, suggestion, oldValue }, onConflict }: { check: Check; item: QualityItem; onConflict: () => void }) {
  const isLink = check.name === 'unmatched-works'
  const isLocation = check.name === 'unmapped-records'
  if (isLink && !suggestion) return null
  if (isLocation && records[0]?.layer === 'roads') return <p className="text-sm">A road needs its line, which comes with a new map file. It cannot be typed here.</p>
  const form = (decision: 'confirm' | 'reject' | 'correct', label: string | undefined, fields: FieldSpec[], newValueOf: (values: Record<string, string>) => string | null) => label && (
    <ActionForm path={`/data-quality/${check.name}/${encodeURIComponent(id)}/decision`} refresh={REFRESH} openLabel={label} saveLabel={label} fields={[...fields, REASON]} onConflict={onConflict}
      toBody={(values) => ({ decision, oldValue, newValue: newValueOf(values), reason: values.reason })}
      confirm={{ title: `${label}?`, text: (values) => {
        const next = isLink && decision === 'confirm' ? suggestion?.name ?? suggestion?.villageId : newValueOf(values)
        return <>{next && <p>{isLink ? 'Link to' : 'New value'}: <strong>{next}</strong></p>}<p>The old value, your name, the reason and the time are kept.</p></>
      } }} />
  )
  const newValue: FieldSpec[] = isLocation
    ? [{ name: 'latitude', label: 'Latitude', kind: 'number', min: '-90', max: '90' }, { name: 'longitude', label: 'Longitude', kind: 'number', min: '-180', max: '180' }]
    : [{ name: 'newValue', label: check.name === 'missing-road-names' ? 'Official name of the road' : 'Right value', kind: 'text' }]
  return (
    <div className="flex flex-wrap gap-x-2">
      {form('confirm', check.confirm, [], () => (isLink ? suggestion?.villageId ?? null : null))}
      {form('correct', check.correct, newValue, (values) => (isLocation ? `${values.latitude}, ${values.longitude}` : values.newValue ?? null))}
      {form('reject', check.reject, [], () => null)}
    </div>
  )
}
