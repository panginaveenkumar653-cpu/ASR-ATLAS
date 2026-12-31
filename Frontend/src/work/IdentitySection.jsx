import { Link } from 'react-router'
import Value, { Coordinates, DayValue, Details, Rupees, Villages } from '../components/Value.jsx'
import { Person, Section } from './parts.jsx'

export default function IdentitySection({ work }) {
  const { location, sanction, agreement } = work
  const hasPoint = Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude)
  return (
    <Section id="identity" title="Identity and contract">
      <Details items={[
        ['ID', <Value>{work.stableId}</Value>],
        ['Original ID', <Value>{work.originalId}</Value>],
        ['Type', <Value>{work.type}</Value>],
        ['Village', <Villages names={work.villages} />],
        ['Gram panchayat', <Value>{work.gp}</Value>],
        ['Mandal', <Value>{work.mandal}</Value>],
        [work.recordKind === 'road' ? 'Location (a point on the road)' : 'Location',
          <><Coordinates location={location} />{hasPoint && <> · <Link to={`/atlas?at=${location.longitude},${location.latitude}`}>Show on map</Link></>}</>],
        ['Department', <Value>{work.department}</Value>],
        ['Grant', <Value>{work.grant}</Value>],
        ['Work status', <Value>{work.status}</Value>],
        ['Progress reported by engineer', Number.isFinite(work.progressPercent)
          ? <>{work.progressPercent}% <small>on <DayValue value={work.progressAsOf} /></small></> : <Value />],
      ]} />
      <h3>Sanction</h3>
      <Details items={[
        ['Sanction number', <Value>{sanction?.number}</Value>],
        ['Sanction date', <DayValue value={sanction?.date} />],
        ['Sanctioned amount', <Rupees value={sanction?.amountRupees} />],
      ]} />
      <h3>Agreement</h3>
      <Details items={[
        ['Agreement number', <Value>{agreement?.number}</Value>],
        ['Agreement date', <DayValue value={agreement?.date} />],
        ['Agreement amount', <Rupees value={agreement?.amountRupees} />],
        ['Contractor', <Person person={work.contractor} />],
      ]} />
    </Section>
  )
}
