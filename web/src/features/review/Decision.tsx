import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, describeError } from '../../api/errors'
import ConfirmDialog from '../../components/ConfirmDialog'
import Value, { DateText } from '../../components/Value'
import { useUser } from '../auth/AuthProvider'
import { today } from '../work/model'
import { whyNotDecide, type Review } from './model'
import { useDecide } from './queries'

// After these, the server may or may not have stored the decision.
const isUnsure = (error: unknown) => error instanceof ApiError && ['unreachable', 'offline', 'badReply', 'server'].includes(error.kind)

/** Accept or return, or the decision that is already stored. What is stored always wins over what was typed here. */
export default function Decision({ review, remarks }: { review: Review; remarks: readonly string[] }) {
  const id = useId()
  const { user } = useUser()
  const { mutate, isPending, error, isSuccess } = useDecide(review.id)
  const [isReturning, setIsReturning] = useState(false)
  const [asking, setAsking] = useState<'accept' | 'return' | null>(null)
  const [reason, setReason] = useState('')
  const [deadline, setDeadline] = useState('')
  const stored = useRef<HTMLDivElement>(null)
  const isDecided = review.decision !== null || review.state === 'Accepted' || review.state === 'Returned'
  const hasTried = isSuccess || error !== null
  useEffect(() => { if (isDecided && hasTried) stored.current?.focus() }, [isDecided, hasTried]) // the buttons are gone, so move on from them

  if (isDecided) {
    return (
      <div ref={stored} tabIndex={-1}>
        {error instanceof ApiError && error.kind === 'conflict' && <p role="alert" className="mb-2 font-medium">Your decision was not saved, because this report was already decided.</p>}
        <StoredDecision review={review} />
      </div>
    )
  }
  const refusal = whyNotDecide(review, user.id)
  if (refusal) return <p>{refusal}</p>

  const send = () => mutate(asking === 'return' ? { decision: 'return', reason: reason.trim(), deadline } : { decision: 'accept' }, { onSettled: () => setAsking(null) })
  return (
    <div className="grid gap-3">
      {error && (
        <p role="alert" className="font-medium text-halted">
          {isUnsure(error) ? 'The server did not confirm the decision. If it was stored, it appears here after a reload. ' : 'Not saved. '}{describeError(error).title}. {describeError(error).message}
        </p>
      )}
      {!isReturning ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={isPending} onClick={() => setAsking('accept')}>Accept report</button>
          <button type="button" className="btn" disabled={isPending} onClick={() => setIsReturning(true)}>Return report</button>
        </div>
      ) : (
        <form aria-label="Return report" className="grid max-w-xl gap-3 rounded border border-field p-3" onSubmit={(event) => { event.preventDefault(); setAsking('return') }}>
          <div className="grid gap-1">
            <label htmlFor={`${id}-reason`} className="font-medium">Reason, and what the engineer must correct</label>
            <textarea id={`${id}-reason`} className="field py-2" rows={3} maxLength={1000} required value={reason} onChange={({ target }) => setReason(target.value)} />
          </div>
          <div className="grid gap-1">
            <label htmlFor={`${id}-deadline`} className="font-medium">Deadline</label>
            <input id={`${id}-deadline`} type="date" className="field" required min={today()} value={deadline} onChange={({ target }) => setDeadline(target.value)} />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary" disabled={isPending || !reason.trim() || !deadline}>Return report</button>
            <button type="button" className="btn" disabled={isPending} onClick={() => setIsReturning(false)}>Cancel</button>
          </div>
        </form>
      )}
      <ConfirmDialog open={asking !== null} title={asking === 'return' ? 'Return this report?' : 'Accept this report?'} confirmLabel={asking === 'return' ? 'Return report' : 'Accept report'} isBusy={isPending} onConfirm={send} onCancel={() => setAsking(null)}>
        {asking === 'return' ? <><p>The engineer must correct it by <strong><DateText value={deadline} /></strong>.</p><p className="mt-2 break-words">Reason: {reason.trim()}</p></> : (
          <>
            <p>Its progress and photos become the accepted record of this work. The decision is stored with your name and cannot be overwritten.</p>
            {remarks.length > 0 && <><p className="mt-2 font-medium">Before you accept:</p><ul className="list-disc pl-5">{remarks.map((remark) => <li key={remark}>{remark}</li>)}</ul></>}
          </>
        )}
      </ConfirmDialog>
    </div>
  )
}

function StoredDecision({ review: { decision, state } }: { review: Review }) {
  if (!decision) return <p><strong>{state}</strong>. Who decided and when: <Value>{null}</Value></p>
  return (
    <>
      <p><strong>{decision.result}</strong> by <Value>{decision.decidedBy}</Value>, <DateText value={decision.decidedAt} withTime /></p>
      {decision.result === 'Returned' && <><p className="break-words">Reason: <Value>{decision.reason}</Value></p><p>Deadline: <DateText value={decision.deadline} /></p></>}
    </>
  )
}
