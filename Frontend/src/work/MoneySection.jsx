import Value, { DayValue, Details, Rupees } from '../components/Value.jsx'
import { Loaded, NotRecorded, Section } from './parts.jsx'
import { pendingIsWrong } from './rules.js'

function PendingWarning({ figures }) {
  return pendingIsWrong(figures) && (
    <p className="notice notice-warning" role="alert">
      These figures do not add up: net passed minus paid is not the pending amount. Report this to the data team.
    </p>
  )
}

const figureItems = (figures) => [
  ['Net amount passed', <Rupees value={figures.netPassedRupees} />],
  ['Paid', <Rupees value={figures.paidRupees} />],
  ['Pending certified payment', <strong><Rupees value={figures.pendingRupees} /></strong>],
]

export default function MoneySection({ request }) {
  return (
    <Section id="money" title="Bills and payments">
      <Loaded request={request}>
        {({ totals, bills, claims }) => (
          <>
            <h3>All certified bills</h3>
            <Details items={figureItems(totals)} />
            <PendingWarning figures={totals} />
            <h3>Each bill</h3>
            {bills.length === 0 && <NotRecorded />}
            {bills.map((bill) => <Bill key={bill.billId} bill={bill} />)}
            <h3>Uncertified claims</h3>
            <p className="intro">Claimed but not passed by the department. Not included in pending certified payment.</p>
            {claims.length === 0 && <NotRecorded />}
            {claims.map((claim) => (
              <article key={claim.claimId} className="card claim">
                <Details items={[
                  ['Claim number', <Value>{claim.claimNumber}</Value>],
                  ['Claimed on', <DayValue value={claim.claimedOn} />],
                  ['Claimed amount', <Rupees value={claim.amountRupees} />],
                  ['With desk', <Value>{claim.deskName}</Value>],
                ]} />
              </article>
            ))}
          </>
        )}
      </Loaded>
    </Section>
  )
}

function Bill({ bill }) {
  return (
    <article className="card">
      <h4>Bill <Value>{bill.billNumber}</Value></h4>
      <Details items={[
        ['Bill date', <DayValue value={bill.billDate} />],
        ['Gross amount', <Rupees value={bill.grossRupees} />],
        ...figureItems(bill),
        ['With desk', <Value>{bill.deskName}</Value>],
        ['At this desk since', <DayValue value={bill.deskSince} />],
      ]} />
      <PendingWarning figures={bill} />
      <h5>Payments against this bill</h5>
      {bill.payments.length === 0 && <NotRecorded />}
      {bill.payments.length > 0 && (
        <ul>
          {bill.payments.map((payment) => (
            <li key={payment.paymentId}>
              <DayValue value={payment.paidOn} />: <Rupees value={payment.amountRupees} />, reference <Value>{payment.reference}</Value>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
