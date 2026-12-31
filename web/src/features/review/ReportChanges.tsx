import type { ReactNode } from 'react'
import Icon from '../../components/Icon'
import Value, { DateText, Money } from '../../components/Value'
import { formatNumber } from '../../lib/format'
import { moneyChange, numberChange, pairQuantities, textChange, type Change, type ReportValues } from './model'

type Quantity = ReportValues['quantities'][number]
const percent = (value: number | null) => (value === null ? <Value>{null}</Value> : `${value}%`)
const done = (quantity: Quantity | null) => (quantity ? <><Value>{quantity.done}</Value>{quantity.planned !== null && ` of ${formatNumber(quantity.planned)}`} {quantity.unit}</> : 'Not reported')

/** What the engineer reports now, beside the last accepted report. */
export default function ReportChanges({ report, lastAccepted }: { report: ReportValues; lastAccepted: ReportValues | null }) {
  const quantities = pairQuantities(report.quantities, lastAccepted?.quantities ?? [])
  const row = (label: string, now: ReactNode, before: (last: ReportValues) => ReactNode, change: (last: ReportValues) => Change) => (
    <Row key={label} label={label} now={now} before={lastAccepted && before(lastAccepted)} change={lastAccepted && change(lastAccepted)} />
  )
  const words = (label: string, field: 'stage' | 'workDone' | 'bottleneck' | 'nextAction') =>
    row(label, <Value>{report[field]}</Value>, (last) => <Value>{last[field]}</Value>, (last) => textChange(report[field], last[field]))
  return (
    <>
      <p className="mb-2">{lastAccepted ? <>Changes since the last accepted report of <DateText value={lastAccepted.reportedAt} />.</> : 'No report was accepted before this one, so there is nothing to compare with.'}</p>
      <ul aria-label="Reported values">
        {words('Stage', 'stage')}
        {row('Progress', percent(report.progressPercent), (last) => percent(last.progressPercent), (last) => numberChange(report.progressPercent, last.progressPercent, 'points'))}
        {row('Expenditure so far', <Money amount={report.expenditure} />, (last) => <Money amount={last.expenditure} />, (last) => moneyChange(report.expenditure, last.expenditure))}
        {quantities.length === 0 && <Row label="Quantities" now={<Value>{null}</Value>} before={null} change={null} />}
        {quantities.map(({ item, now, before, change }) => row(`Quantity: ${item}`, done(now), () => done(before), () => change))}
        {words('Work done', 'workDone')}
        {words('Bottleneck', 'bottleneck')}
        {words('Next action', 'nextAction')}
      </ul>
    </>
  )
}

function Row({ label, now, before, change }: { label: string; now: ReactNode; before: ReactNode; change: Change | null }) {
  return (
    <li className="grid grid-cols-2 gap-x-4 border-b border-line py-2 md:grid-cols-[12rem_1fr_1fr_12rem]">
      <h3 className="col-span-2 font-semibold md:col-span-1">{label}</h3>
      <p className="min-w-0 break-words"><small className="block text-muted">This report</small>{now}</p>
      {change && <p className="min-w-0 break-words"><small className="block text-muted">Last accepted</small>{before}</p>}
      {change && <p className={`col-span-2 md:col-span-1 ${change.text === 'No change' ? 'text-muted' : 'font-medium'}`}><small className="block font-normal text-muted">Change</small>{change.isLower && <Icon name="warning" className="mr-1 inline text-suspected" />}{change.text}</p>}
    </li>
  )
}
