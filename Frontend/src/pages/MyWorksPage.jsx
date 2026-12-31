import { isPage } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { myWorkColumns } from '../config/columns.jsx'

// The server works out who is asking from the session. No user ID is sent.
export default function MyWorksPage() {
  const paging = usePaging()
  const request = useApi(`/my/works?${paging.query}`, isPage)
  return (
    <>
      <h1>My assigned works</h1>
      <p className="intro">Works assigned to you by the district officer. If one is missing, ask the district office.</p>
      <RecordList caption="My assigned works" columns={myWorkColumns} request={request} paging={paging} />
    </>
  )
}
