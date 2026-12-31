import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '../../components/Badge'
import Value, { DateText, Money } from '../../components/Value'
import { formatNumber } from '../../lib/format'
import { EXISTING_LABEL } from '../../lib/words'
import { keyOf, titleText } from '../atlas/model'
import { GROUPS, groupOf, PEOPLE, urgentFirst, type Group, type NearbyItem } from './model'
import PersonLine from '../../components/PersonLine'
import { Facts, LongList } from '../../components/Section'
import { DistanceNote, DistanceText, FarWarning } from './parts'

const PEOPLE_KEYS = Object.keys(PEOPLE) as (keyof typeof PEOPLE)[]
const isWork = (item: NearbyItem) => item.status !== EXISTING_LABEL

interface WorksListProps {
  items: readonly NearbyItem[]
  group: Group | null
  onClearGroup: () => void
  selectedKey: string | null
  onShowOnMap: (item: NearbyItem) => void
}

export function WorksList({ items, group, onClearGroup, selectedKey, onShowOnMap }: WorksListProps) {
  const shown = urgentFirst(group ? items.filter((item) => groupOf(item) === group) : items)
  // The chosen one is shown on top, so a click on the map never points at a hidden row.
  const chosen = shown.find((item) => keyOf(item) === selectedKey)
  const label = GROUPS.find(({ key }) => key === group)?.label
  return (
    <>
      <DistanceNote />
      <p className="mb-1 font-medium" data-testid="works-total">
        {formatNumber(shown.length)} {label ? `of ${formatNumber(items.length)}: ${label}` : 'works and buildings'}
        {group && <button type="button" className="btn ml-3" onClick={onClearGroup}>Show all</button>}
      </p>
      {shown.length === 0 ? <p>{group ? 'None at this distance.' : 'No works or buildings are recorded within this distance.'}</p> : (
        <LongList label="Works" items={chosen ? [chosen, ...shown.filter((item) => item !== chosen)] : shown} first={10} keyOf={keyOf}
          render={(item) => <WorkRow item={item} isChosen={item === chosen} onShowOnMap={() => onShowOnMap(item)} />} />
      )}
    </>
  )
}

function WorkRow({ item, isChosen, onShowOnMap }: { item: NearbyItem; isChosen: boolean; onShowOnMap: () => void }) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => { if (isChosen) row.current?.scrollIntoView?.({ block: 'nearest' }) }, [isChosen])
  const title = titleText(item)
  return (
    <div ref={row} className={`grid gap-1 ${isChosen ? 'border-l-4 border-brand pl-2' : ''}`}>
      <div className="flex items-start justify-between gap-x-3">
        <h3 className="min-w-0 grow font-medium break-words">{item.workId ? <Link to={`/works/${encodeURIComponent(item.workId)}`}>{title}</Link> : title}</h3>
        {item.geometry && <button type="button" className="btn" aria-label={`Show ${title} on the map`} onClick={onShowOnMap}>Map</button>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge status={item.status} sourceText={item.sourceStatus} />
        {item.isOverdue && <strong className="text-halted"><span aria-hidden="true">⚠ </span>Overdue</strong>}
        <span className="text-sm">{item.relation === 'linked' ? 'Linked to this village' : 'Nearby'}</span>
      </div>
      <Facts items={[
        ['Type', <Value>{item.type}</Value>],
        ['Progress', item.progressPercent === null ? <Value>{null}</Value> : `${item.progressPercent}%`],
        ['Cost', <Money amount={item.cost} />],
        ['Department', <Value>{item.department}</Value>],
        ['Distance', <DistanceText {...item} />],
        ['Last update', <DateText value={item.lastUpdateAt} />],
      ]} />
      <FarWarning {...item} />
    </div>
  )
}

/** Who is in charge of each work. A building with no active work has no one in charge of work. */
export function PeopleList({ items, group }: { items: readonly NearbyItem[]; group: Group | null }) {
  const works = urgentFirst(items.filter((item) => isWork(item) && (!group || groupOf(item) === group)))
  if (works.length === 0) return <p>There is no work here to be in charge of.</p>
  return (
    <LongList label="People for each work" items={works} first={3} keyOf={keyOf} render={(item) => (
      <>
        <h3 className="font-medium break-words">{titleText(item)}</h3>
        <p className="text-sm">Department: <Value>{item.department}</Value></p>
        <div className="mt-1 grid gap-x-6 gap-y-2 @lg:grid-cols-2 print:grid-cols-5 print:gap-x-3">{PEOPLE_KEYS.map((key) => <PersonLine key={key} role={PEOPLE[key]} person={item.people[key]} />)}</div>
      </>
    )} />
  )
}
