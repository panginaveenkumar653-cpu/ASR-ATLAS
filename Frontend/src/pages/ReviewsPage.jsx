import { isPage } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import { LiveStatus, useLive } from '../live/LiveProvider.jsx'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { reviewColumns } from '../config/columns.jsx'

export default function ReviewsPage() {
  const paging = usePaging()
  const request = useApi(`/reviews?${paging.query}`, isPage)
  const connected = useLive('reviews', 'all', request.refresh)
  return (
    <>
      <h1>Reports to review</h1>
      <p className="intro">Oldest first. Accept each report, or return it with a reason and a deadline.</p>
      <LiveStatus connected={connected} onRefresh={request.refresh} />
      <RecordList caption="Reports to review" columns={reviewColumns} request={request} paging={paging} />
    </>
  )
}
