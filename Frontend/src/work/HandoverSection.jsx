import StatusBadge from '../components/StatusBadge.jsx'
import Value, { DayValue, Details, Rupees } from '../components/Value.jsx'
import { FileLink, Section } from './parts.jsx'
import { handoverStatus } from './rules.js'

const LABELS = {
  transferred: <StatusBadge tone="ok">Handed over</StatusBadge>,
  pending: <StatusBadge tone="warning">Handover pending</StatusBadge>,
  'not-due': <StatusBadge>Not due: work is not complete</StatusBadge>,
  'not-recorded': <Value />,
}

export default function HandoverSection({ work, billing }) {
  const status = handoverStatus(work)
  const { handover } = work
  const pending = billing.data?.totals.pendingRupees
  return (
    <Section id="handover" title="Handover">
      <p>{LABELS[status]}</p>
      {status === 'pending' && <p>The work stays here until a dated transfer document is recorded.</p>}
      {pending > 0 && (
        <p className="notice notice-warning">
          <Rupees value={pending} /> of certified payment is still pending. <a href="#money">See the bills</a>
        </p>
      )}
      <Details items={[
        ['Transferred on', <DayValue value={handover?.transferredOn} />],
        ['Transfer document number', <><Value>{handover?.documentNumber}</Value>{handover?.file && <> · <FileLink file={handover.file}>Open document</FileLink></>}</>],
        ['Handed over by', <Value>{handover?.handedOverBy}</Value>],
        ['Received by', <Value>{handover?.receivedBy}</Value>],
      ]} />
    </Section>
  )
}
