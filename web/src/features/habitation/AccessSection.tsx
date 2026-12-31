import { useState } from 'react'
import { describeError } from '../../api/errors'
import { AccessBadge } from '../../components/Badge'
import ConfirmDialog from '../../components/ConfirmDialog'
import Value, { DateText } from '../../components/Value'
import type { AccessState } from '../../lib/words'
import type { Habitation } from './model'
import { LongList } from '../../components/Section'
import { DistanceNote, DistanceText, FarWarning } from './parts'
import { useDecideAccess } from './queries'

export default function AccessSection({ habitation }: { habitation: Habitation }) {
  const { access, mapCheck, accessDecisions, doliStatus, nearestRoad, canDecideAccess } = habitation
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>Road access:</span> <AccessBadge access={access} />
        {access === 'Suspected unconnected' && <strong>Needs field check</strong>}
      </div>
      {/* Its own line: no road does not mean Doli. */}
      <p>Doli status: <Value>{doliStatus}</Value></p>
      <div>
        <p>Nearest BT/CC/WBM road: {nearestRoad
          ? <><strong><DistanceText {...nearestRoad} /></strong> · {nearestRoad.name?.trim() || <span className="text-muted italic">Road name not recorded</span>} ({nearestRoad.surface})</>
          : <span className="text-muted italic">None recorded</span>}</p>
        {nearestRoad && <><FarWarning {...nearestRoad} /><DistanceNote /></>}
      </div>

      <div className="grid gap-x-6 gap-y-3 @xl:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Map check</h3>
          {mapCheck ? <><AccessBadge access={mapCheck.access} /> <p className="text-sm text-muted">Checked on <DateText value={mapCheck.checkedAt} /></p></> : <Value>{null}</Value>}
        </div>
        <div>
          <h3 className="text-sm font-semibold">Field check by an officer</h3>
          {accessDecisions.length === 0 ? <Value>{null}</Value> : (
            <LongList label="Field checks, newest first" items={accessDecisions} first={1} keyOf={(row) => row.id} render={(row) => (
              <>
                <AccessBadge access={row.access} />
                <p className="text-sm text-muted"><Value>{row.decidedBy}</Value>, <DateText value={row.decidedAt} /></p>
                <p className="text-sm">Note: <Value>{row.note}</Value></p>
              </>
            )} />
          )}
        </div>
      </div>
      {/* The API says who may decide, and checks it again when the decision is sent. */}
      {canDecideAccess && !isOpen && <p><button type="button" className="btn" onClick={() => setIsOpen(true)}>Record a field check</button></p>}
      {canDecideAccess && isOpen && <DecisionForm id={habitation.id} onDone={() => setIsOpen(false)} />}
    </div>
  )
}

const CHOICES = ['Connected', 'Confirmed unconnected'] as const satisfies readonly AccessState[]

function DecisionForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [access, setAccess] = useState<AccessState | null>(null)
  const [note, setNote] = useState('')
  const [isAsking, setIsAsking] = useState(false)
  const { mutate, isPending, error } = useDecideAccess(id)
  const save = () => {
    if (access) mutate({ access, note: note.trim() }, { onSuccess: onDone, onError: () => setIsAsking(false) })
  }
  return (
    <form className="grid gap-3 rounded border border-field p-3 print:hidden" onSubmit={(event) => { event.preventDefault(); setIsAsking(true) }}>
      <fieldset>
        <legend className="font-medium">What did the field check find?</legend>
        {CHOICES.map((choice) => (
          <label key={choice} className="flex min-h-11 items-center gap-2"><input type="radio" name="access" className="size-5 accent-brand" checked={access === choice} onChange={() => setAccess(choice)} /> {choice}</label>
        ))}
      </fieldset>
      <label className="grid gap-1 font-medium">
        Note: who went, when, and what they saw
        <textarea className="field py-2" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      {error && <p role="alert" className="font-medium text-halted">Not saved. {describeError(error).title}. {describeError(error).message}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={!access || !note.trim() || isPending}>Save field check</button>
        <button type="button" className="btn" disabled={isPending} onClick={onDone}>Cancel</button>
      </div>
      <ConfirmDialog open={isAsking} title="Save this field check?" confirmLabel="Save field check" isBusy={isPending} onConfirm={save} onCancel={() => setIsAsking(false)}>
        <p>Road access will be <strong>{access}</strong>. Your name and today’s date are kept with it. It cannot be deleted later, only followed by a new check.</p>
      </ConfirmDialog>
    </form>
  )
}
