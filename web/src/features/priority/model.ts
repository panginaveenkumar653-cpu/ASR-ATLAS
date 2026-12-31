// GET /access-priority. The server ranks. This page shows why, and never works out a score.
import { z } from 'zod'
import { ACCESS_STATES } from '../../lib/words'

export const FACTORS = { distance: 'Distance to a road', doli: 'Doli status', households: 'Households', facilities: 'Distance to PHC and school' } as const
export type Factor = keyof typeof FACTORS
export const FACTOR_NAMES = Object.keys(FACTORS) as Factor[]

const text = z.string().nullable()
const metres = z.number().nonnegative().nullable()
const points = z.number().nonnegative().nullable() // null: left out of the score, because the value is missing

export const weightsSchema = z.object({
  approved: z.boolean().nullish(), // only a clear true counts as approved
  approvedBy: text, approvedAt: text,
  items: z.array(z.object({ factor: z.enum(FACTOR_NAMES), weight: z.number().min(0).max(100), rule: text })),
}).refine(({ items }) => FACTOR_NAMES.every((name) => items.filter(({ factor }) => factor === name).length === 1), 'each factor once')
export type Weights = z.infer<typeof weightsSchema>

export const villageSchema = z.object({
  rank: z.number().int().positive().nullable(), id: z.string(), name: text, gp: text, mandal: text, access: z.enum(ACCESS_STATES).nullable(),
  score: z.number().min(0).max(100).nullable(), confidence: z.enum(['high', 'medium', 'low']).nullable(),
  reasons: z.object({
    distance: z.object({ straightMetres: metres, points }),
    doli: z.object({ status: text, points }),
    households: z.object({ count: z.number().int().nonnegative().nullable(), points }),
    facilities: z.object({ phcMetres: metres, schoolMetres: metres, points }), // straight lines
  }),
})
export type PriorityVillage = z.infer<typeof villageSchema>
export const priorityPageSchema = z.object({ weights: weightsSchema, items: z.array(villageSchema), total: z.number().int().nonnegative(), nextCursor: z.string().nullable() })

/** What is not recorded for a village, by name. */
export function missingOf({ reasons: { distance, doli, households, facilities } }: Pick<PriorityVillage, 'reasons'>): string[] {
  return [
    distance.straightMetres === null && 'distance to a road',
    !doli.status?.trim() && 'Doli status',
    households.count === null && 'households',
    facilities.phcMetres === null && 'distance to a PHC',
    facilities.schoolMetres === null && 'distance to a school',
  ].filter((name) => name !== false)
}

/** A missing value must be left out of the score and must lower the confidence. Says so when the server did not do that. */
export function faultOf(village: Pick<PriorityVillage, 'reasons' | 'confidence'>): string | null {
  const { distance, doli, households, facilities } = village.reasons
  const isScoredWithoutValue = [
    distance.straightMetres === null && distance.points !== null, !doli.status?.trim() && doli.points !== null, households.count === null && households.points !== null,
    facilities.phcMetres === null && facilities.schoolMetres === null && facilities.points !== null,
  ].some(Boolean)
  if (isScoredWithoutValue) return 'Do not use this score. A value that is not recorded was scored.'
  return village.confidence === 'high' && missingOf(village).length > 0 ? 'The confidence says high, but values are missing.' : null
}
