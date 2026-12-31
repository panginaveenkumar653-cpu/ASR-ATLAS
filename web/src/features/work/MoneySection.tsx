import { Fragment, type ReactNode } from 'react'
import { Facts } from '../../components/Section'
import Value, { DateText, Money } from '../../components/Value'
import { isZero } from '../../lib/money'
import { billName, isOverpaid, pendingOf, totalPending, type Bill, type WorkMoney } from './model'

export default function MoneySection({ money: { bills, uncertifiedClaims } }: { money: WorkMoney }) {
  return (
    <div className="grid gap-4">
      <div>
        <h3 className="font-semibold">Certified bills</h3>
        <p className="mb-2 text-sm text-muted">Pending certified payment = net amount passed − payments made against that bill</p>
        {bills.length === 0 ? <p>No certified bill is recorded.</p> : (
          <>
            <p className="mb-2">Pending on all certified bills: <strong data-testid="total-pending"><PendingTotal bills={bills} /></strong></p>
            <ul aria-label="Certified bills" className="grid gap-3 lg:grid-cols-2">{bills.map((bill) => <BillCard key={bill.id} bill={bill} />)}</ul>
          </>
        )}
      </div>
      <section aria-labelledby="uncertified" className="rounded border-2 border-dashed border-field p-3">
        <h3 id="uncertified" className="font-semibold">Claims not certified yet</h3>
        <p className="text-sm text-muted">These are not part of the pending certified payment above.</p>
        {uncertifiedClaims.length === 0 ? <p>No uncertified claim is recorded.</p> : (
          <ul aria-label="Uncertified claims">
            {uncertifiedClaims.map((claim) => (
              <li key={claim.id} className="break-inside-avoid border-t border-line py-2 first:border-0">
                <Facts items={[['Claim', <Value>{claim.reference}</Value>], ['Date', <DateText value={claim.date} />], ['Claimed', <Money amount={claim.amount} />], ['Waiting at', <Value>{claim.desk}</Value>]]} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

const CannotCalculate = ({ missing }: { missing: readonly string[] }) => <>Cannot calculate. Missing: {missing.join('; ')}</>

function PendingTotal({ bills }: { bills: readonly Bill[] }) {
  const total = totalPending(bills)
  return total.missing ? <CannotCalculate missing={total.missing} /> : <Money amount={total.pending} />
}

function BillCard({ bill }: { bill: Bill }) {
  const result = pendingOf(bill)
  const isPaid = result.missing === null && isZero(result.pending)
  return (
    <li className="break-inside-avoid rounded border border-line p-3">
      <h4 className="font-medium">{billName(bill)}</h4>
      <Facts items={[['Date', <DateText value={bill.date} />], ['Certified', <Money amount={bill.certifiedAmount} />], ['Waiting at', isPaid && !bill.desk?.trim() ? 'No desk, fully paid' : <Value>{bill.desk}</Value>]]} />
      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-0.5">
        <Row label="Net amount passed"><Money amount={bill.netPassed} /></Row>
        {bill.payments === null && <Row label="− Payments made"><Value>{null}</Value></Row>}
        {bill.payments?.length === 0 && <Row label="− Payments made">None made</Row>}
        {bill.payments?.map((payment) => <Row key={payment.id} label={<>− Payment <Value>{payment.reference}</Value>, <DateText value={payment.date} /></>}><Money amount={payment.amount} /></Row>)}
        {result.missing === null && <><dt className="border-t border-ink pt-1 font-semibold">= Pending certified payment</dt><dd className="border-t border-ink pt-1 pl-4 text-right font-semibold"><Money amount={result.pending} /></dd></>}
      </dl>
      {result.missing && <p className="mt-1 border-t border-ink pt-1 font-semibold"><CannotCalculate missing={result.missing} /></p>}
      {isPaid && <p className="text-sm">Fully paid</p>}
      {result.missing === null && isOverpaid(result.pending) && <p className="text-sm font-medium text-halted">Payments are more than the amount passed. Check the data.</p>}
    </li>
  )
}
const Row = ({ label, children }: { label: ReactNode; children: ReactNode }) => <Fragment><dt className="min-w-0 break-words">{label}</dt><dd className="pl-4 text-right">{children}</dd></Fragment>
