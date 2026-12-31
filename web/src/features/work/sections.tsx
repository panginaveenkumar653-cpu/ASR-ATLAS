import { lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import ActionForm from '../../components/ActionForm'
import CallButton from '../../components/CallButton'
import PersonLine from '../../components/PersonLine'
import { Facts, LongList } from '../../components/Section'
import { Skeleton } from '../../components/States'
import Value, { DateText, Money } from '../../components/Value'
import type { DamageMark, LayerData } from '../atlas/MapView'
import { keyOf, LAYERS, type AtlasFeature } from '../atlas/model'
import { OFFICER_ROLES, openIssues, statusOf, today, type Issue, type Officer, type Work } from './model'
import { actionPaths, workKeys } from './queries'

const MapView = lazy(() => import('../atlas/MapView'))
const isBlank = (value: unknown) => value === null || value === undefined || value === ''

// ---- 1. Identity and location

export function Location({ work, damage }: { work: Work; damage: readonly DamageMark[] }) {
  const { villages } = work
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <Facts items={[['Original ID', <Value>{work.originalId}</Value>], ['Type', <Value>{work.type}</Value>], ['Department', <Value>{work.department}</Value>]]} />
        <h3 className="mt-3 font-semibold">{villages.length > 1 ? `Serves ${villages.length} villages` : 'Village'}</h3>
        {villages.length === 0 ? <Value>{null}</Value> : (
          <ul aria-label="Linked villages">
            {villages.map((village) => (
              <li key={village.id} className="py-1"><Link to={`/habitations/${encodeURIComponent(village.id)}`}><Value>{village.name}</Value></Link>{' '}<small className="text-muted"><Value>{village.gp}</Value> GP, <Value>{village.mandal}</Value> mandal</small></li>
            ))}
          </ul>
        )}
        {villages.length > 1 && <p className="mt-1 text-sm">This is one work with one cost. The cost is for all these villages together, not for each.</p>}
      </div>
      <div className="print:hidden"><WorkMap work={work} damage={damage} /></div>
    </div>
  )
}

function WorkMap({ work, damage }: { work: Work; damage: readonly DamageMark[] }) {
  const navigate = useNavigate()
  const [problem, setProblem] = useState<string | null>(null)
  const { data, features, own } = useMemo(() => mapFeatures(work), [work])
  const onPick = useCallback((keys: string[]) => {
    const village = keys.find((key) => key.startsWith('habitations:'))
    if (village) void navigate(`/habitations/${encodeURIComponent(village.slice('habitations:'.length))}`)
  }, [navigate])
  if (!own) return <p>The location of this work is not recorded, so it cannot be shown on a map.</p>
  return (
    <>
      <div className="h-64 overflow-hidden rounded border border-line">
        <Suspense fallback={<div className="p-4"><Skeleton label="Loading map" /></div>}>
          <MapView data={data} layers={LAYERS} features={features} selected={own} damage={damage} fitKey={work.id} isComplete={false} freeSpace="all" onPick={onPick} onProblem={setProblem} />
        </Suspense>
      </div>
      {damage.length > 0 && <p className="text-sm">Red with white dashes: open road damage.</p>}
      {problem && <p role="status" className="text-sm">{problem}</p>}
    </>
  )
}

function mapFeatures(work: Work): { data: LayerData; features: ReadonlyMap<string, AtlasFeature>; own: AtlasFeature | null } {
  const { geometry, layer, id, name, type, sourceStatus, villages } = work
  const shared = { status: null, sourceStatus: null, access: null, workId: null }
  const own: AtlasFeature | null = geometry && {
    type: 'Feature', geometry, properties: { ...shared, layer, id, name, type, villages: villages.flatMap((village) => village.name ?? []), gp: null, mandal: null, status: statusOf(work).status, sourceStatus, workId: id },
  }
  const points = villages.flatMap((village): AtlasFeature[] => (village.location ? [{
    type: 'Feature', geometry: { type: 'Point', coordinates: [village.location.longitude, village.location.latitude] },
    properties: { ...shared, layer: 'habitations', id: village.id, name: village.name, type: null, villages: null, gp: village.gp, mandal: village.mandal, access: village.access },
  }] : []))
  const all = own ? [own, ...points] : points
  const only = (wanted: string) => ({ type: 'FeatureCollection' as const, features: all.filter(({ properties }) => properties.layer === wanted) })
  return { own, features: new Map(all.map((feature) => [keyOf(feature.properties), feature])), data: { habitations: only('habitations'), roads: only('roads'), structures: only('structures') } }
}

// ---- 2. Grant, sanction, agreement, contractor

/** A block with nothing in it says "Not recorded" once, not once for each line. */
function Block({ title, raw, children }: { title: string; raw: object | null; children: ReactNode }) {
  return <div className="break-inside-avoid"><h3 className="font-semibold">{title}</h3>{raw === null || Object.values(raw).every(isBlank) ? <Value>{null}</Value> : children}</div>
}

export function Contract({ work: { grant, sanction, agreement, contractor } }: { work: Work }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Block title="Grant" raw={grant}><Facts items={[['Name', <Value>{grant?.name}</Value>], ['Reference', <Value>{grant?.reference}</Value>], ['Year', <Value>{grant?.year}</Value>]]} /></Block>
      <Block title="Sanction" raw={sanction}><Facts items={[['Reference', <Value>{sanction?.reference}</Value>], ['Date', <DateText value={sanction?.date} />], ['Amount', <Money amount={sanction?.amount} />]]} /></Block>
      <Block title="Agreement" raw={agreement}><Facts items={[['Reference', <Value>{agreement?.reference}</Value>], ['Date', <DateText value={agreement?.date} />], ['Value', <Money amount={agreement?.value} />]]} /></Block>
      <Block title="Contractor" raw={contractor}><PersonLine role="Name" person={contractor} /></Block>
    </div>
  )
}

// ---- 3. Officers

const ROLES = Object.keys(OFFICER_ROLES) as (keyof typeof OFFICER_ROLES)[]
export function Officers({ officers }: { officers: readonly Officer[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {ROLES.map((role) => {
        const own = officers.filter((officer) => officer.role === role).sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (b.from ?? '').localeCompare(a.from ?? ''))
        return (
          <div key={role}>
            <h3 className="font-semibold">{OFFICER_ROLES[role]}</h3>
            {own.length === 0 ? <Value>{null}</Value> : (
              <ul aria-label={`${OFFICER_ROLES[role]} officers`}>
                {own.map((officer) => (
                  <li key={officer.id} className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line py-1.5">
                    <span><Value>{officer.name}</Value> <strong className="text-sm">{officer.isCurrent ? 'Now' : 'Earlier'}</strong><br />
                      <small className="text-muted">From <DateText value={officer.from} /> {officer.isCurrent ? 'until now' : <>to <DateText value={officer.to} /></>}</small></span>
                    {officer.isCurrent && (officer.phone?.trim() ? <CallButton phone={officer.phone} name={officer.name} /> : <span className="text-sm">Phone: <Value>{null}</Value></span>)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---- 4. Dates

export function Dates({ dates: { start, originalTarget, extensions, completed } }: { dates: Work['dates'] }) {
  return (
    <ul aria-label="Dates" className="max-w-3xl">
      <DateRow label="Started" value={start} />
      <DateRow label="Original target date" value={originalTarget} />
      {extensions.map((extension, index) => (
        <DateRow key={extension.id} label={`Approved extension ${index + 1}`} value={extension.newTarget}>
          <Facts items={[['Approved', <DateText value={extension.approvedAt} />], ['By', <Value>{extension.approvedBy}</Value>], ['Reference', <Value>{extension.reference}</Value>], ['Reason', <Value>{extension.reason}</Value>]]} />
        </DateRow>
      ))}
      {extensions.length === 0 && <li className="border-b border-line py-1.5 text-sm">No approved extension is recorded.</li>}
      <DateRow label="Completed" value={completed} />
    </ul>
  )
}
const DateRow = ({ label, value, children }: { label: string; value: string | null; children?: ReactNode }) => (
  <li className="border-b border-line py-1.5"><span className="inline-block w-52">{label}</span> <strong><DateText value={value} /></strong>{children}</li>
)

// ---- 6. Bottleneck

export function Bottlenecks({ work }: { work: Work }) {
  const { issues, actions } = work
  const open = openIssues(issues)
  const closed = issues.filter(({ status }) => status === 'closed').sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))
  return (
    <>
      <h3 className="font-semibold">Open</h3>
      {open.length === 0 ? <p>No open bottleneck is recorded.</p> : <LongList label="Open bottlenecks" items={open} first={5} keyOf={({ id }) => id} render={(issue) => <IssueRow issue={issue} workId={work.id} />} />}
      {actions.canAddIssue && (
        <ActionForm refresh={workKeys(work.id)} path={actionPaths.addIssue(work.id)} openLabel="Add a bottleneck" saveLabel="Save bottleneck" fields={[
          { name: 'reason', label: 'What is holding the work up?', kind: 'long' },
          { name: 'ownerId', label: 'Who must act?', kind: 'choice', options: actions.issueOwners.map(({ id, name, role }) => ({ value: id, label: `${name ?? 'Name not recorded'}, ${role ?? 'role not recorded'}` })) },
          { name: 'dueDate', label: 'Due date', kind: 'date', min: today() },
        ]} />
      )}
      {closed.length > 0 && <><h3 className="mt-4 font-semibold">Closed</h3><LongList label="Closed bottlenecks" items={closed} first={5} keyOf={({ id }) => id} render={(issue) => <IssueRow issue={issue} workId={work.id} />} /></>}
    </>
  )
}

function IssueRow({ issue, workId }: { issue: Issue; workId: string }) {
  const isOpen = issue.status === 'open'
  return (
    <>
      <p className="font-medium break-words"><Value>{issue.reason}</Value> {isOpen && issue.isOverdue && <strong className="text-halted">Overdue</strong>}</p>
      <Facts items={[
        ['Status', isOpen ? 'Open' : 'Closed'], ['Opened', <DateText value={issue.openedAt} />], ['Due', <DateText value={issue.dueDate} />],
        ...(isOpen ? [['Days open', <Value>{issue.daysOpen}</Value>] as const] : [['Closed', <DateText value={issue.closedAt} />] as const, ['Closed by', <Value>{issue.closedBy}</Value>] as const, ['Closure proof', <Value>{issue.closureProof}</Value>] as const]),
      ]} />
      <div className="mt-1 max-w-md"><PersonLine role="Action owner" person={issue.owner} /></div>
      {isOpen && issue.canClose && (
        <ActionForm refresh={workKeys(workId)} path={actionPaths.closeIssue(issue.id)} openLabel="Close this bottleneck" saveLabel="Close bottleneck" fields={[
          { name: 'closureProof', label: 'Closure proof: the letter, order or report that shows it is solved', kind: 'long' },
        ]} />
      )}
    </>
  )
}

// ---- 8. Handover

export function Handover({ work, pendingPayment }: { work: Work; pendingPayment: ReactNode }) {
  const { handover, actions } = work
  const isDone = statusOf(work).status === 'Handed over'
  return (
    <>
      {handover ? <Facts items={[
        ['Transfer document', <Value>{handover.documentReference}</Value>], ['Handover date', <DateText value={handover.handoverDate} />],
        ['Recorded by', <Value>{handover.recordedBy}</Value>], ['Recorded on', <DateText value={handover.recordedAt} />],
      ]} /> : <p>No transfer document is recorded.</p>}
      {!isDone && statusOf(work).status === 'Completed, handover pending' && <p className="mt-1">The work is finished, but it is not handed over until the transfer document is recorded.</p>}
      {pendingPayment}
      {actions.canRecordHandover && !isDone && (
        <ActionForm refresh={workKeys(work.id)} path={actionPaths.handover(work.id)} openLabel="Record handover" saveLabel="Record handover"
          fields={[{ name: 'documentReference', label: 'Transfer document reference', kind: 'text' }, { name: 'handoverDate', label: 'Handover date', kind: 'date', max: today() }]}
          confirm={{ title: 'Record this handover?', text: (values) => <p>Document <strong>{values.documentReference}</strong>, dated <strong><DateText value={values.handoverDate} /></strong>. The work becomes “Handed over”, and your name and today’s date are kept with it.</p> }} />
      )}
    </>
  )
}

// ---- 9. Field notes

export function FieldNotes({ notes }: { notes: Work['fieldNotes'] }) {
  return (
    <>
      <h3 className="font-semibold">Original text</h3>
      {notes?.text?.trim() ? <blockquote className="border-l-4 border-line pl-3 break-words whitespace-pre-wrap">{notes.text}</blockquote> : <Value>{null}</Value>}
      {notes && notes.extracted.length > 0 && (
        <>
          <h3 className="mt-3 font-semibold">Values taken from the notes</h3>
          <ul aria-label="Values taken from the notes">
            {notes.extracted.map((row) => (
              <li key={row.id} className="border-b border-line py-1.5">
                {row.label}: <strong><Value>{row.value}</Value></strong>{' '}
                <small className={row.isVerified ? 'text-muted' : 'font-medium'}>{row.isVerified
                  ? <>Verified by <Value>{row.verifiedBy}</Value>, <DateText value={row.verifiedAt} /></>
                  : <><span aria-hidden="true">⚠ </span>Extracted from notes, needs checking</>}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
