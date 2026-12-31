import { useParams } from 'react-router'
import { isBilling, isWork } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import { ErrorState, Loading } from '../components/States.jsx'
import { RecordName } from '../components/Value.jsx'
import BottleneckSection from '../work/BottleneckSection.jsx'
import DamageSection from '../work/DamageSection.jsx'
import { AiSection, HistorySection, PhotosSection, ReportsSection } from '../work/EvidenceSections.jsx'
import HandoverSection from '../work/HandoverSection.jsx'
import IdentitySection from '../work/IdentitySection.jsx'
import MoneySection from '../work/MoneySection.jsx'
import { DatesSection, OfficersSection } from '../work/PeopleAndDates.jsx'

const CONTENTS = [
  ['identity', 'Identity'], ['officers', 'Officers'], ['dates', 'Dates'], ['money', 'Bills'],
  ['bottlenecks', 'Bottlenecks'], ['photos', 'Photos'], ['reports', 'Reports'], ['ai', 'AI results'],
  ['handover', 'Handover'], ['damage', 'Damage'], ['history', 'History'],
]

export default function WorkPage() {
  const path = `/works/${encodeURIComponent(useParams().id)}`
  const request = useApi(path, isWork)
  if (request.status === 'loading') return <Loading label="Loading work" />
  if (request.status === 'error') return <ErrorState error={request.error} onRetry={request.reload} />
  return <WorkFile work={request.data} path={path} />
}

function WorkFile({ work, path }) {
  const billing = useApi(`${path}/bills`, isBilling) // used by two sections
  return (
    <>
      <h1><RecordName row={work} /></h1>
      <nav className="contents" aria-label="On this page">
        {CONTENTS.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </nav>
      <IdentitySection work={work} />
      <OfficersSection officers={work.officers} />
      <DatesSection work={work} />
      <MoneySection request={billing} />
      <BottleneckSection path={path} />
      <PhotosSection path={path} />
      <ReportsSection path={path} />
      <AiSection path={path} workId={work.stableId} />
      <HandoverSection work={work} billing={billing} />
      <DamageSection path={path} />
      <HistorySection path={path} />
    </>
  )
}
