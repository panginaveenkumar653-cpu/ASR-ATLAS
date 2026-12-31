import { Link } from 'react-router'
import { isPage } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { proposalColumns } from '../config/columns.jsx'

export default function ProposalsPage() {
  const paging = usePaging()
  const request = useApi(`/habitation-proposals?${paging.query}`, isPage)
  return (
    <>
      <div className="page-head">
        <h1>Proposed habitations</h1>
        <Link className="button" to="/proposals/new">Propose a habitation</Link>
      </div>
      <p className="intro">A proposal is not an official habitation until an officer approves it.</p>
      <RecordList caption="Proposed habitations" columns={proposalColumns} request={request} paging={paging} />
    </>
  )
}
