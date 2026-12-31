import { z } from 'zod'
import { distanceMetres, geometrySchema, type Spot } from '../lib/geometry'
import { valueText } from '../lib/format'
import { t } from '../strings'

const text = z.string().nullable()
const number = z.number().nonnegative().nullable()
const acceptedSchema = z.object({
  reportId: z.string(), reportedAt: text, stage: text, progressPercent: number, expenditure: text, workDone: text, bottleneck: text, nextAction: text,
  quantities: z.array(z.object({ item: z.string(), done: number, planned: number, unit: text })),
})
export type Accepted = z.infer<typeof acceptedSchema>
export const workSchema = z.object({
  id: z.string().min(1), layer: z.enum(['roads', 'structures']), name: text, type: text, villages: z.array(z.string()), mandal: text,
  status: z.enum(['Not started', 'In progress', 'Halted', 'Completed, handover pending', 'Handed over']).nullable(), sourceStatus: text,
  lastVisitAt: text, dueDate: text,
  returned: z.object({ reportId: z.string(), reason: text, deadline: text, returnedBy: text, /** Which photos to take again. null: the server does not say. */ viewpointIds: z.array(z.string()).nullable().default(null) }).nullable(),
  geometry: geometrySchema.nullable(),
  // A round that was saved by an earlier version of the app does not have these three.
  lastAccepted: acceptedSchema.nullable().default(null), stages: z.array(z.string()).default([]), quantityItems: z.array(z.object({ item: z.string(), planned: number, unit: text })).default([]),
  /** What the photo guide draws. null: no plan is drawn. */
  plan: z.enum(['building', 'road', 'bridge', 'tank']).nullable().default(null),
  viewpoints: z.array(z.object({ id: z.string(), name: text, side: z.enum(['front', 'back', 'left', 'right', 'start', 'along', 'end', 'approachStart', 'approachEnd', 'side', 'under', 'pipe']).nullable().default(null), lastPhoto: z.object({ id: z.string(), takenAt: text }).nullable() })),
})
export type Work = z.infer<typeof workSchema>
export const roundPageSchema = z.object({ items: z.array(workSchema), total: z.number().int().nonnegative(), nextCursor: z.string().nullable() })

export const workName = ({ name, layer, type, villages, id }: Work) =>
  (name?.trim() || (layer === 'roads' ? t.work.roadName(valueText(type), valueText(villages.join(', ')), id) : t.work.noName(id)))

export interface RoundRow { work: Work; metres: number | null; isOverdue: boolean }

/** Overdue first, then nearest. Without a location: overdue first, then by due date. What is unknown comes last. */
export function sortRound(works: readonly Work[], here: Spot | null, today: string): RoundRow[] {
  const rows = works.map((work): RoundRow => ({
    work, metres: here && work.geometry ? distanceMetres(here, work.geometry) : null,
    isOverdue: work.dueDate !== null && work.dueDate.slice(0, 10) < today,
  }))
  const due = ({ work }: RoundRow) => work.dueDate ?? '9999'
  return rows.sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue)
    || (here ? compare(a.metres ?? Infinity, b.metres ?? Infinity) : 0) || compare(due(a), due(b)) || compare(a.work.id, b.work.id))
}
const compare = <T extends string | number>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0)
