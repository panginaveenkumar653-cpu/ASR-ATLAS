import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { isPage, isStaff } from '../api/checks.js'
import { useApi } from '../api/useApi.js'
import AssignForm from '../components/AssignForm.jsx'
import AssignmentList from '../components/AssignmentList.jsx'
import RecordList, { usePaging } from '../components/RecordList.jsx'
import { ErrorState, Loading } from '../components/States.jsx'
import Value from '../components/Value.jsx'
import { historyColumns } from '../config/columns.jsx'
import { roleLabel } from '../config/roles.js'

export default function StaffPage() {
  const id = encodeURIComponent(useParams().id)
  const paging = usePaging()
  const staff = useApi(`/staff/${id}`, isStaff)
  const history = useApi(`/staff/${id}/history?${paging.query}`, isPage)
  const [saved, setSaved] = useState({ count: 0, message: '' })

  function handleSaved(message) {
    setSaved(({ count }) => ({ count: count + 1, message })) // the new count gives an empty form
    staff.reload()
    history.reload()
  }

  return (
    <>
      <p><Link to="/staff">← All staff</Link></p>
      {saved.message && <p className="notice" role="status">✓ {saved.message}</p>}
      {staff.status === 'loading' && <Loading label="Loading person" />}
      {staff.status === 'error' && <ErrorState error={staff.error} onRetry={staff.reload} />}
      {staff.status === 'ready' && (
        <>
          <h1><Value>{staff.data.name}</Value></h1>
          <p><Value>{roleLabel(staff.data.role)}</Value></p>
          <AssignmentList title="Areas now" items={staff.data.areaAssignments} onSaved={handleSaved} />
          <AssignmentList title="Works now" items={staff.data.workAssignments} onSaved={handleSaved} />
          <h2>Add an assignment</h2>
          <AssignForm key={saved.count} userId={staff.data.userId} onSaved={handleSaved} />
        </>
      )}
      <h2>History</h2>
      <p className="intro">Every change adds a dated row. Rows are never edited or removed.</p>
      <RecordList caption="Assignment history" columns={historyColumns} request={history} paging={paging} />
    </>
  )
}
