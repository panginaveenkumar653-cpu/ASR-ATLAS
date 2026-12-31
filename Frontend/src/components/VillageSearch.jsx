import { useNavigate } from 'react-router'
import SearchBox from './SearchBox.jsx'
import Value from './Value.jsx'

export default function VillageSearch() {
  const navigate = useNavigate()
  return (
    <SearchBox
      id="village-search" label="Find a village" path="/villages/search" noneText="No village found with this name."
      onChoose={(village) => navigate(`/villages/${encodeURIComponent(village.stableId)}`)}
      renderItem={(village) => (
        <>
          <strong><Value>{village.name}</Value></strong>
          <small>GP: <Value>{village.gp}</Value> · Mandal: <Value>{village.mandal}</Value></small>
        </>
      )}
    />
  )
}
