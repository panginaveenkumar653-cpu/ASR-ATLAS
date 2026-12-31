import type { ReactNode } from 'react'
import CallButton from '../../components/CallButton'
import Value, { DateText, Money } from '../../components/Value'
import { openIssues, type Work } from './model'

/** Four short answers, each made from API fields only. */
export default function Answers({ work }: { work: Work }) {
  const { scope, agreement, dates, accepted, actionOwner } = work
  const [issue, ...others] = openIssues(work.issues)
  const extension = dates.extensions.at(-1)
  const quantities = accepted?.quantities ?? []
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <Answer question="What was promised?">
        <p className="line-clamp-3 font-medium" title={scope ?? undefined}><Value>{scope}</Value></p>
        <Line label="Agreement"><Money amount={agreement?.value} /></Line>
        <Line label="Target"><DateText value={dates.originalTarget} />{extension && <>, extended to <DateText value={extension.newTarget} /></>}</Line>
      </Answer>
      <Answer question="What is delivered?">
        <p className="font-medium"><Progress percent={accepted?.progressPercent ?? null} /></p>
        <Line label="Stage"><Value>{accepted?.stage}</Value></Line>
        {quantities.length <= 1 ? <Line label="Quantity">{quantities[0] ? <Quantity {...quantities[0]} /> : <Value>{null}</Value>}</Line> : (
          <details className="text-sm">
            <summary className="min-h-6">Quantity: <Quantity {...quantities[0] as Quantities} /> and {quantities.length - 1} more</summary>
            <ul>{quantities.slice(1).map((quantity) => <li key={quantity.item}><Quantity {...quantity} /></li>)}</ul>
          </details>
        )}
      </Answer>
      <Answer question="What is holding it up?">
        {!issue ? <p className="font-medium">No open bottleneck is recorded</p> : (
          <>
            <p className="line-clamp-2 font-medium" title={issue.reason ?? undefined}><Value>{issue.reason}</Value></p>
            <Line label="Open for">{issue.daysOpen === null ? <Value>{null}</Value> : `${issue.daysOpen} ${issue.daysOpen === 1 ? 'day' : 'days'}`}</Line>
            <Line label="Due"><DateText value={issue.dueDate} />{issue.isOverdue && <strong className="text-halted"> Overdue</strong>}</Line>
            {others.length > 0 && <p className="text-sm"><a href="#bottleneck">{others.length} more open</a></p>}
          </>
        )}
      </Answer>
      <Answer question="Who is responsible?">
        <p className="font-medium"><Value>{actionOwner?.name}</Value></p>
        {actionOwner && (actionOwner.phone?.trim() ? <CallButton phone={actionOwner.phone} name={actionOwner.name} /> : <Line label="Phone"><Value>{null}</Value></Line>)}
      </Answer>
    </div>
  )
}

const Answer = ({ question, children }: { question: string; children: ReactNode }) => (
  <section aria-label={question} className="break-inside-avoid rounded border border-line px-3 py-2"><h2 className="text-sm text-muted">{question}</h2>{children}</section>
)
const Line = ({ label, children }: { label: string; children: ReactNode }) => <p className="text-sm"><span className="text-muted">{label}: </span>{children}</p>

function Progress({ percent }: { percent: number | null }) {
  if (percent === null) return <>Progress: <Value>{null}</Value></>
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="h-2 min-w-0 grow overflow-hidden rounded bg-line"><span className="block h-full rounded-r bg-brand" style={{ width: `${percent}%` }} /></span>
      <span data-testid="accepted-progress">{percent}% accepted</span>
    </span>
  )
}

type Quantities = NonNullable<Work['accepted']>['quantities'][number]
const Quantity = ({ item, done, planned, unit }: Quantities) => <>{item}: <Value>{done}</Value> of <Value>{planned}</Value> {unit}</>
