// The six follow-up queues, in the order shown. `unit` says what one number counts.
// The server decides which records belong in each queue and sends the rule as text.
export const QUEUES = [
  { key: 'missing-reports', label: 'Missing reports', unit: 'works' },
  { key: 'delayed', label: 'Delayed', unit: 'works' },
  { key: 'stalled', label: 'Stalled', unit: 'works' },
  { key: 'unpaid-bills', label: 'Unpaid certified bills', unit: 'bills', isBills: true },
  { key: 'returned-reports', label: 'Returned reports', unit: 'reports' },
  { key: 'awaiting-handover', label: 'Awaiting handover', unit: 'works' },
]
