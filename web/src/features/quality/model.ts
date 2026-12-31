import { z } from 'zod'
import { LAYERS } from '../atlas/model'

const text = z.string().nullable()
const metres = z.number().nonnegative().nullable()
const recordSchema = z.object({ id: z.string(), workId: text, layer: z.enum(LAYERS), name: text, type: text, villages: z.array(z.string()).nullable(), gp: text, mandal: text, lengthMetres: metres.optional() })
export type QualityRecord = z.infer<typeof recordSchema>

export const itemSchema = z.object({
  id: z.string(),
  records: z.array(recordSchema).min(1), // two or more when records may be the same
  label: text, // the repeated ID, or the name of the value taken from a note
  oldValue: text, // what is stored now
  noteText: text,
  suggestion: z.object({ villageId: z.string(), name: text, gp: text, mandal: text, distanceMetres: metres }).nullable(),
  history: z.array(z.object({ id: z.string(), decision: z.enum(['confirm', 'reject', 'correct']), oldValue: text, newValue: text, user: text, reason: text, at: text })),
  canDecide: z.boolean(),
})
export type QualityItem = z.infer<typeof itemSchema>

export interface Check {
  name: string
  label: string
  help: string
  confirm?: string
  reject?: string
  correct?: string
}
export const CHECKS: readonly Check[] = [
  { name: 'repeated-ids', label: 'Repeated IDs', help: 'More than one record has the same original ID. Nothing is merged until an officer decides.', confirm: 'They are the same record', reject: 'They are different records' },
  { name: 'duplicate-lines', label: 'Duplicate road lines', help: 'These lines lie on each other. Their length is not added twice until officials confirm that they are two roads.', confirm: 'It is one road', reject: 'They are two roads' },
  { name: 'missing-road-names', label: 'Missing road names', help: 'The source has no name for these roads. Enter only an official name.', correct: 'Enter the name' },
  { name: 'unmatched-works', label: 'Works not matched to a village', help: 'The nearest village is only a suggestion. A work is linked only when an officer confirms it.', confirm: 'Confirm the link', reject: 'Not this village' },
  { name: 'unmapped-records', label: 'Unmapped records', help: 'These records have no location, so they are in the counts but not on the map.', correct: 'Enter the location' },
  { name: 'note-values', label: 'Values extracted from notes', help: 'A program read these values from a note. They are not official until an officer checks them against the note.', confirm: 'The value is right', correct: 'Correct the value', reject: 'Not a real value' },
]
export const findCheck = (name: string | null): Check => CHECKS.find((check) => check.name === name) ?? (CHECKS[0] as Check)
