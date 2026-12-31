// REFERENCE FIGURES ONLY, copied from the source Excel by the team.
// They are never used as, or in place of, an imported count.
import { habitationColumns, recordColumns } from './columns.jsx'

export const RECONCILIATION = [
  { key: 'habitations', label: 'Habitations', expected: 3905, columns: habitationColumns },
  { key: 'suspected-no-road', label: 'Suspected no road', expected: 457, columns: habitationColumns },
  { key: 'roads', label: 'Roads', expected: 2435, columns: recordColumns },
  { key: 'structures', label: 'Structures', expected: 5594, columns: recordColumns },
  { key: 'works-in-progress', label: 'Works in progress', expected: 606, columns: recordColumns },
  { key: 'halted-or-stopped', label: 'Halted or stopped', expected: 548, columns: recordColumns },
  { key: 'not-grounded', label: 'Not grounded', expected: 60, columns: recordColumns },
]
