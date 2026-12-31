// `expected` is a reference figure from the source Excel. null = none supplied.
import {
  fieldNoteColumns, identicalLineColumns, repeatedIdColumns, roadColumns, unmatchedWorkColumns,
} from './columns.jsx'

export const QUALITY_ISSUES = [
  {
    key: 'repeated-structure-ids', label: 'Repeated structure IDs', expected: 927, columns: repeatedIdColumns,
    help: 'Structure rows whose original ID is used more than once. The stable ID tells them apart.',
  },
  {
    key: 'repeated-road-ids', label: 'Repeated road IDs', expected: 521, columns: repeatedIdColumns,
    help: 'Road rows whose original ID is used more than once. The stable ID tells them apart.',
  },
  {
    key: 'identical-road-lines', label: 'Identical road lines', expected: 108, columns: identicalLineColumns,
    help: 'Road records drawn with exactly the same line. Rows in one group share a line.',
  },
  {
    key: 'unnamed-roads', label: 'Unnamed roads', expected: 770, columns: roadColumns,
    help: 'Roads with no name in the source data.',
  },
  {
    key: 'unmatched-works', label: 'Works matching no village', expected: 174, columns: unmatchedWorkColumns,
    help: 'The nearest village is only a suggestion. An officer must confirm each one.',
  },
  {
    key: 'field-notes', label: 'Values from Field notes', expected: null, columns: fieldNoteColumns,
    help: 'Values read out of free text. Compare each with the original note before relying on it.',
  },
  {
    key: 'unmapped-roads', label: 'Unmapped roads', expected: null, columns: roadColumns,
    help: 'Road records with no line, so they cannot be drawn on the map.',
  },
]
