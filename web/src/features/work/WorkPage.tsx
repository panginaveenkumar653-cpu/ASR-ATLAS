import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { StatusBadge } from '../../components/Badge'
import { Section, StaleNote } from '../../components/Section'
import { ErrorState, Skeleton } from '../../components/States'
import Value, { DateText, Money } from '../../components/Value'
import { isZero } from '../../lib/money'
import { titleText } from '../atlas/model'
import { marksOf, useOpenDamage } from '../damage/model'
import OpenDamage from '../damage/OpenDamage'
import Answers from './Answers'
import { isOverpaid, statusOf, totalPending, type Work } from './model'
import MoneySection from './MoneySection'
import { useMoney, useOfficers, useReports, useViewpoints, useWork } from './queries'
import { Reports, Viewpoints } from './ReportsSection'
import { Bottlenecks, Contract, Dates, FieldNotes, Handover, Location, Officers } from './sections'

export default function WorkPage() {
  const { id = '' } = useParams()
  return <WorkLoader key={id} id={id} />
}

function WorkLoader({ id }: { id: string }) {
  const { data, error, refetch } = useWork(id)
  if (data) return <>{error && <StaleNote onRetry={() => void refetch()} />}<WorkFile work={data} /></>
  return (
    <>
      <title>Work · ASR ATLAS</title>
      <h1 className="mb-3">Work</h1>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Skeleton label="Loading work" lines={8} />}
    </>
  )
}

const resultOf = <T,>({ data, error, refetch }: { data: T | undefined; error: unknown; refetch: () => unknown }) => ({ data, error, retry: () => void refetch() })

function WorkFile({ work }: { work: Work }) {
  const money = useMoney(work.id)
  const officers = useOfficers(work.id)
  const reports = useReports(work.id)
  const viewpoints = useViewpoints(work.id)
  const isRoad = work.layer === 'roads'
  const damage = useOpenDamage(`workId=${encodeURIComponent(work.id)}`, isRoad)
  const marks = useMemo(() => marksOf(damage.data ?? []), [damage.data])
  const loaded = { data: work, error: null, retry: () => {} }
  const name = titleText({ ...work, villages: work.villages.flatMap((village) => village.name ?? []) })
  const { status, differs } = statusOf(work)
  return (
    <>
      <title>{`${name} · ASR ATLAS`}</title>
      <h1 className="line-clamp-2 break-words" title={name}>{name}</h1>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <StatusBadge status={status} sourceText={work.sourceStatus} />
        <span>ID: <Value>{work.originalId}</Value></span>
        <span>Department: <Value>{work.department}</Value></span>
        <span>{work.villages.length > 1 ? 'Villages' : 'Village'}: <VillageNames villages={work.villages} /></span>
        <span>Last accepted update: <DateText value={work.accepted?.updatedAt} /></span>
      </div>
      {differs && <p className="mt-1 text-sm font-medium"><span aria-hidden="true">⚠ </span>The record says “{work.status ?? 'Not recorded'}”. A finished work stays “Completed, handover pending” until its transfer document is recorded.</p>}
      <div className="my-3"><Answers work={work} /></div>

      <Section title="Identity and location" result={loaded}>{(data) => <Location work={data} damage={marks} />}</Section>
      <Section title="Grant, sanction, agreement and contractor" result={loaded}>{(data) => <Contract work={data} />}</Section>
      <Section title="Officers" result={resultOf(officers)}>{(data) => <Officers officers={data} />}</Section>
      <Section title="Dates" result={loaded}>{({ dates }) => <Dates dates={dates} />}</Section>
      <div id="money" className="scroll-mt-4"><Section title="Money" result={resultOf(money)}>{(data) => <MoneySection money={data} />}</Section></div>
      <div id="bottleneck" className="scroll-mt-4"><Section title="Bottleneck" result={loaded}>{(data) => <Bottlenecks work={data} />}</Section></div>
      {isRoad && <Section title="Open road damage" result={resultOf(damage)}>{(data) => <OpenDamage records={data} />}</Section>}
      <Section title="Photos by viewpoint" result={resultOf(viewpoints)}>{(data) => <Viewpoints viewpoints={data} />}</Section>
      <Section title="Weekly reports, AI results and decisions" result={resultOf(reports)}>{(data) => <Reports reports={data} />}</Section>
      <Section title="Handover" result={loaded}>{(data) => <Handover work={data} pendingPayment={<PendingNote bills={money.data?.bills} />} />}</Section>
      <Section title="Field notes" result={loaded}>{({ fieldNotes }) => <FieldNotes notes={fieldNotes} />}</Section>
    </>
  )
}

function VillageNames({ villages }: { villages: Work['villages'] }) {
  const [first, ...others] = villages
  if (!first) return <Value>{null}</Value>
  return <><Link to={`/habitations/${encodeURIComponent(first.id)}`}><Value>{first.name}</Value></Link>{others.length > 0 && ` and ${others.length} more, listed below`}</>
}

/** Handover does not settle a bill, so what is unpaid is said here too. */
function PendingNote({ bills }: { bills: Parameters<typeof totalPending>[0] | undefined }) {
  if (!bills || bills.length === 0) return null
  const total = totalPending(bills)
  const link = <a href="#money">See the bills</a>
  if (total.missing) return <p className="mt-1">The pending certified payment cannot be calculated. {link}</p>
  if (isZero(total.pending) || isOverpaid(total.pending)) return null
  return <p className="mt-1">Still to be paid on certified bills: <strong><Money amount={total.pending} /></strong>. {link}</p>
}
