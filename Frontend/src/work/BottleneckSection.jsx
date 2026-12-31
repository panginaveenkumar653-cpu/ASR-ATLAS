import { isItemList } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import StatusBadge from '../components/StatusBadge.jsx'
import Value, { DayValue, Details } from '../components/Value.jsx'
import { FileLink, Loaded, Person, Section } from './parts.jsx'

function State({ item }) {
  if (item.closedOn && !item.closureProof) return <StatusBadge tone="warning">Closed without proof</StatusBadge>
  if (item.closedOn) return <StatusBadge tone="ok">Closed</StatusBadge>
  return item.isOverdue === true
    ? <StatusBadge tone="warning">Open, past due date</StatusBadge>
    : <StatusBadge>Open</StatusBadge>
}

export default function BottleneckSection({ path }) {
  const request = useApi(`${path}/bottlenecks`, isItemList)
  return (
    <Section id="bottlenecks" title="Bottlenecks">
      <Loaded request={request} isEmpty={(data) => data.items.length === 0}>
        {({ items }) => items.map((item) => (
          <article key={item.bottleneckId} className="card">
            <h3><Value>{item.description}</Value></h3>
            <p><State item={item} /></p>
            <Details items={[
              ['Raised on', <DayValue value={item.raisedOn} />],
              ['Action owner', <Person person={item.actionOwner} />],
              ['Next action', <Value>{item.nextAction}</Value>],
              ['Due date', <DayValue value={item.dueDate} />],
              ['Closed on', <DayValue value={item.closedOn} />],
              ['Closure proof', <><Value>{item.closureProof?.description}</Value>{item.closureProof?.file && <> · <FileLink file={item.closureProof.file}>Open proof</FileLink></>}</>],
            ]} />
          </article>
        ))}
      </Loaded>
    </Section>
  )
}
