// A test page for the shared components, with invented rows. The build never includes it.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ApiError } from '../../src/api/errors'
import { AccessBadge, StatusBadge } from '../../src/components/Badge'
import CallButton from '../../src/components/CallButton'
import ConfirmDialog from '../../src/components/ConfirmDialog'
import DataTable from '../../src/components/DataTable'
import FilterBar from '../../src/components/FilterBar'
import { ErrorState, Skeleton } from '../../src/components/States'
import Value, { DateText, Distance, Money } from '../../src/components/Value'
import { ACCESS_STATES, EXISTING_LABEL, WORK_STATUSES } from '../../src/lib/words'
import '../../src/index.css'

const statuses = [...WORK_STATUSES, EXISTING_LABEL, null] as const
const rows = statuses.map((status, index) => ({
  id: String(index), status, name: index % 3 ? `SAMPLE పాడేరు ${index}` : null, amount: index % 2 ? '1250000.00' : null,
}))

function Gallery() {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <main className="mx-auto grid max-w-7xl gap-4 p-4">
      <h1>SAMPLE components</h1>
      <FilterBar values={{ mandal: 'x' }} onChange={() => {}} onClear={() => {}} filters={[
        { name: 'mandal', label: 'Mandal', options: [{ value: 'x', label: 'Sample' }] }, { name: 'grant', label: 'Grant', options: [] }, { name: 'year', label: 'Year', options: null },
      ]} />
      <DataTable caption="Sample" rows={rows} rowKey={(row) => row.id} total={3905} onLoadMore={() => {}} columns={[
        { key: 'name', header: 'Name', render: (row) => <Value>{row.name}</Value> },
        { key: 'status', header: 'Status', render: (row) => <StatusBadge status={row.status} sourceText={row.status === 'Halted' ? 'Halted / stopped' : null} /> },
        { key: 'amount', header: 'Amount', align: 'right', render: (row) => <Money amount={row.amount} /> },
        { key: 'date', header: 'Date', render: () => <DateText value="2026-12-31" /> },
        { key: 'distance', header: 'Distance', align: 'right', render: () => <Distance metres={1250} /> },
      ]} />
      <div className="flex flex-wrap items-center gap-2">
        {ACCESS_STATES.map((access) => <AccessBadge key={access} access={access} />)}
        <CallButton phone="+91 90000 00000" />
      </div>
      <Skeleton label="Loading sample" />
      <ErrorState error={new ApiError('server', 500, { requestId: 'sample-request' })} onRetry={() => {}} />
      <button type="button" className="btn" onClick={() => setIsOpen(true)}>Open dialog</button>
      <ConfirmDialog open={isOpen} title="Return this report?" confirmLabel="Return report" onCancel={() => setIsOpen(false)} onConfirm={() => {}}>Sample text.</ConfirmDialog>
    </main>
  )
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<Gallery />)
