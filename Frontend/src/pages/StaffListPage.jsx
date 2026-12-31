import { isPage } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { staffColumns } from '../config/columns.jsx'

export default function StaffListPage() {
  const paging = usePaging()
  const request = useApi(`/staff?${paging.query}`, isPage)
  return (
    <>
      <h1>Staff and assignments</h1>
      <p className="intro">Select a person to see or change their areas and works.</p>
      <RecordList caption="Staff" columns={staffColumns} request={request} paging={paging} />
    </>
  )
}
