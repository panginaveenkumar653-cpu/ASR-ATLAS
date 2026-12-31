import { isItemList } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import StatusBadge from '../components/StatusBadge.jsx'
import Value, { DateValue, DayValue, Details } from '../components/Value.jsx'
import { FileLink, Loaded, Person, Section } from './parts.jsx'
import { repairStatus } from './rules.js'

const PASSABILITY = {
  passable: 'Passable',
  passable_with_difficulty: 'Passable with difficulty',
  not_passable: 'Not passable',
}
const REPAIR = {
  verified: <StatusBadge tone="ok">Repair verified</StatusBadge>,
  unverified: <StatusBadge tone="warning">Repair reported, not verified</StatusBadge>,
  'not-recorded': <StatusBadge tone="warning">Repair not recorded</StatusBadge>,
}

export default function DamageSection({ path }) {
  const request = useApi(`${path}/damage`, isItemList)
  return (
    <Section id="damage" title="Damage records">
      <Loaded request={request} isEmpty={(data) => data.items.length === 0}>
        {({ items }) => items.map((item) => (
          <article key={item.damageId} className="card">
            <h3><Value>{item.description}</Value></h3>
            <p>
              {REPAIR[repairStatus(item.repair)]}{' '}
              {item.isOverdue === true && <StatusBadge tone="warning">Past deadline</StatusBadge>}
            </p>
            <Details items={[
              ['Reported on', <DateValue value={item.reportedAt} />],
              ['Stretch', <Value>{item.stretch}</Value>],
              ['Passability', <Value>{PASSABILITY[item.passability] ?? item.passability}</Value>],
              ['Owner', <Person person={item.owner} />],
              ['Deadline', <DayValue value={item.deadline} />],
              ['Repaired on', <DayValue value={item.repair?.repairedOn} />],
              ['Verified by', <Value>{item.repair?.verifiedBy}</Value>],
              ['Verified on', <DateValue value={item.repair?.verifiedAt} />],
              ['Repair proof', <FileLink file={item.repair?.file}>Open proof</FileLink>],
            ]} />
          </article>
        ))}
      </Loaded>
    </Section>
  )
}
