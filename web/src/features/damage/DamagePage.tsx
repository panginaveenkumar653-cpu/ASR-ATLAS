import { useState } from 'react'
import { Link } from 'react-router'
import ActionForm from '../../components/ActionForm'
import CallButton from '../../components/CallButton'
import { ConflictNote, PagedList, usePagedList } from '../../components/PagedList'
import Photo from '../../components/Photo'
import PhotoInput, { type SentPhoto } from '../../components/PhotoInput'
import { Facts } from '../../components/Section'
import Value, { DateText } from '../../components/Value'
import { useUrlState } from '../../lib/useUrlState'
import { useUser } from '../auth/AuthProvider'
import { isFieldStaff } from '../auth/roles'
import DamageForm from './DamageForm'
import { checkOf, damageSchema, roadName, stretchText, type Damage } from './model'

const STATES = [['not_closed', 'Not closed'], ['awaiting_check', 'Repaired, awaiting check'], ['closed', 'Closed'], ['all', 'All']] as const
const REFRESH = [['damage']]

export default function DamagePage() {
  const { user } = useUser()
  const [params, setParams] = useUrlState()
  const [state] = STATES.find(([value]) => value === params.get('state')) ?? STATES[0]
  const only = params.get('id') // one record, opened from the map or a work file
  const query = new URLSearchParams({ ...(only ? { id: only } : state !== 'all' && { state }) }).toString()
  const result = usePagedList(['damage', 'list', query], `/damage-records${query && `?${query}`}`, damageSchema)
  const [isAdding, setIsAdding] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [hasConflict, setHasConflict] = useState(false)
  return (
    <>
      <title>Road damage · ASR ATLAS</title>
      <h1 className="mb-3">Road damage</h1>
      {isFieldStaff(user.role) && !isAdding && <p className="mb-3"><button type="button" className="btn-primary" onClick={() => { setIsAdding(true); setIsSaved(false) }}>Record damage</button></p>}
      {isSaved && <p role="status" className="mb-2 font-medium">Damage record saved.</p>}
      {isAdding && <DamageForm onClose={() => setIsAdding(false)} onSaved={() => { setIsAdding(false); setIsSaved(true) }} />}
      {hasConflict && <ConflictNote onClose={() => setHasConflict(false)} />}
      {only ? <p>One record is shown. <Link to="/damage">Show the list</Link></p> : (
        <div className="flex max-w-xs items-center gap-2"><label htmlFor="list-state">Show</label>
          <select id="list-state" className="field" value={state} onChange={({ target }) => setParams(new URLSearchParams({ state: target.value }))}>{STATES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </div>
      )}
      <PagedList result={result} label="Damage records" empty="No damage record matches this choice." render={(record) => <DamageRow record={record} onConflict={() => setHasConflict(true)} />} />
    </>
  )
}

const Photos = ({ photos, of }: { photos: Damage['photos']; of: string }) => (photos.length > 0
  ? <div className="my-2 flex flex-wrap gap-3">{photos.map((photo) => <Photo key={photo.id} photo={{ ...photo, viewpoint: of }} />)}</div> : <p className="text-sm text-muted">No photo of the {of.toLowerCase()}</p>)

function DamageRow({ record, onConflict }: { record: Damage; onConflict: () => void }) {
  const { user } = useUser()
  const { id, road, state, description, passability, photos, owner, deadline, isOverdue, reportedBy, reportedAt, repairs, canRepair } = record
  const check = checkOf(record, user.id)
  return (
    <>
      <h2 className="break-words">{road.workId ? <Link to={`/works/${encodeURIComponent(road.workId)}`}>{roadName(record)}</Link> : roadName(record)}</h2>
      <p className="font-medium">{state}{state !== 'Closed' && isOverdue && ' · Overdue'}</p>
      <p className="break-words"><Value>{description}</Value></p>
      <Facts items={[
        ['Stretch', <Value>{stretchText(record)}</Value>], ['Passability', <Value>{passability}</Value>], ['Mandal', <Value>{road.mandal}</Value>],
        ['Deadline', <DateText value={deadline} />], ['Recorded by', <Value>{reportedBy}</Value>], ['On', <DateText value={reportedAt} withTime />],
      ]} />
      <p className="flex flex-wrap items-center gap-x-3">Owner: <Value>{owner?.name}</Value> {state !== 'Closed' && owner?.phone?.trim() && <CallButton phone={owner.phone} name={owner.name} />}</p>
      <Photos photos={photos} of="Damage" />
      {repairs.length > 0 && (
        <ol aria-label="Repairs" className="grid gap-2">
          {repairs.map((repair) => (
            <li key={repair.id} className="border-l-4 border-line pl-3">
              <p><strong>Repaired</strong> by <Value>{repair.repairedBy.name}</Value>, <DateText value={repair.repairedAt} withTime />. Proof: <Value>{repair.note}</Value></p>
              <Photos photos={repair.photos} of="Repair" />
              <p>{repair.check ? <><strong>Check {repair.check.result.toLowerCase()}</strong> by <Value>{repair.check.checkedBy}</Value>, <DateText value={repair.check.checkedAt} withTime />. Note: <Value>{repair.check.note}</Value></> : 'Not checked yet'}</p>
            </li>
          ))}
        </ol>
      )}
      {state === 'Open' && canRepair && <RepairForm id={id} onConflict={onConflict} />}
      {check?.refusal && <p className="mt-2">{check.refusal}</p>}
      {check && !check.refusal && (
        <div className="flex flex-wrap gap-x-2">
          {([['pass', 'Confirm the repair', 'The record is closed.'], ['fail', 'Repair not accepted', 'The record is open again. This repair and your note are kept.']] as const).map(([word, label, text]) => (
            <ActionForm key={word} path={`/damage-records/${encodeURIComponent(id)}/verify`} refresh={REFRESH} openLabel={label} saveLabel={label} fields={[{ name: 'note', label: 'What did you check?', kind: 'long' }]}
              toBody={({ note }) => ({ repairId: check.repairId, result: word, note })} confirm={{ title: `${label}?`, text: () => text }} onConflict={onConflict} />
          ))}
        </div>
      )}
    </>
  )
}

/** Closing starts with proof: a note and at least one photo. */
function RepairForm({ id, onConflict }: { id: string; onConflict: () => void }) {
  const [photos, setPhotos] = useState<SentPhoto[]>([])
  const [isSending, setIsSending] = useState(false)
  return (
    <ActionForm path={`/damage-records/${encodeURIComponent(id)}/repair`} refresh={REFRESH} openLabel="Record a repair" saveLabel="Save repair" isReady={photos.length > 0 && !isSending} onConflict={onConflict}
      fields={[{ name: 'note', label: 'What was repaired?', kind: 'long' }]} toBody={({ note }) => ({ note, photoIds: photos.map((photo) => photo.id) })}>
      <PhotoInput label="Photos of the repair (at least one)" purpose="repair" photos={photos} onChange={setPhotos} onBusy={setIsSending} />
      <p className="text-sm text-muted">Another officer must check the repair before the record is closed.</p>
    </ActionForm>
  )
}
