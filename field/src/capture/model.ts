import { z } from 'zod'
import { distanceMetres, type Geometry } from '../lib/geometry'

/** From /config. The app has no limits of its own. */
export const limitsSchema = z.object({ buildingMetres: z.number().positive(), roadMetres: z.number().positive(), weakAccuracyMetres: z.number().positive() })
export type Limits = z.infer<typeof limitsSchema>
export const configSchema = z.object({ gpsLimits: limitsSchema })

/** Exactly what Android reported. Nothing here is rounded, moved or hidden. */
export const fixSchema = z.object({ latitude: z.number(), longitude: z.number(), accuracyMetres: z.number().nullable(), fixedAt: z.string(), isMock: z.boolean().nullable() })
export type Fix = z.infer<typeof fixSchema>

const checkSchema = z.object({
  result: z.enum(['near', 'far', 'weak', 'mock', 'noFix', 'notChecked']),
  distanceMetres: z.number().nullable(), limitMetres: z.number().nullable(),
})
export type GpsCheck = z.infer<typeof checkSchema>
const qualitySchema = z.object({ brightness: z.number(), sharpness: z.number(), warnings: z.array(z.enum(['blurry', 'dark', 'bright'])) })
export type Quality = z.infer<typeof qualitySchema>
const compassSchema = z.object({ magneticDegrees: z.number(), trueDegrees: z.number().nullable(), /** 0 = not calibrated, 3 = good */ calibration: z.number() })
export type Compass = z.infer<typeof compassSchema>

/** What is kept with each photo. It is written once, together with the photo, and never changed. */
export const photoRecordSchema = z.object({
  clientPhotoUuid: z.string(), workId: z.string(), viewpointId: z.string(), viewpointName: z.string().nullable(), userId: z.string(),
  takenAt: z.string(), timeZone: z.string(), utcOffsetMinutes: z.number(),
  location: fixSchema.nullable(), check: checkSchema, needsReview: z.boolean(), reviewReason: z.string().nullable(),
  compass: compassSchema.nullable(), quality: qualitySchema.nullable(),
  sha256: z.string(), appVersion: z.string().nullable(),
})
export type PhotoRecord = z.infer<typeof photoRecordSchema>

/**
 * Is the phone at the work? GPS accuracy counts in favour of the engineer: it is "far" only when even the nearest
 * possible place is over the limit. A fix that is too weak proves nothing, so it never counts as "near".
 */
export function checkLocation(fix: Fix | null, geometry: Geometry | null, limits: Limits | null): GpsCheck {
  const limitMetres = limits && geometry ? (geometry.type === 'Point' ? limits.buildingMetres : limits.roadMetres) : null
  const metres = fix && geometry ? distanceMetres(fix, geometry) : null
  const answer = (result: GpsCheck['result']): GpsCheck => ({ result, distanceMetres: metres, limitMetres })
  if (!fix) return answer('noFix')
  if (fix.isMock) return answer('mock')
  if (metres === null || limitMetres === null || !limits) return answer('notChecked')
  if (metres - (fix.accuracyMetres ?? 0) > limitMetres) return answer('far')
  return answer(isWeak(fix, limits) ? 'weak' : 'near')
}
export const isWeak = ({ accuracyMetres }: Fix, limits: Limits | null) => accuracyMetres === null || (limits !== null && accuracyMetres > limits.weakAccuracyMetres)
/** Someone must explain these. The others go for review by themselves. */
export const needsReason = ({ result }: GpsCheck) => result === 'far' || result === 'mock'
