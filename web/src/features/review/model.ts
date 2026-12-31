// GET /reviews/:reportId, and the rules for comparing a report with the last accepted one.
import { z } from 'zod'
import { formatMoney, formatNumber, MONEY_PATTERN, parseDate } from '../../lib/format'
import { isZero, sumMoney } from '../../lib/money'
import { WORK_STATUSES } from '../../lib/words'
import { isGeometry, type Geometry } from '../atlas/model'

const text = z.string().nullable()
const amount = z.number().nonnegative().nullable()
const REPORT_STATES = ['Pending sync', 'Reported, awaiting review', 'Accepted', 'Returned'] as const
const locationSchema = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable()

const checkSchema = z.object({
  kind: z.enum(['exact_duplicate', 'very_similar', 'wrong_side', 'blurred', 'dark', 'far_from_site']),
  // The other photo, for the two checks that compare photos.
  match: z.object({ takenAt: text, workId: text, workName: text, isSameWeek: z.boolean() }).nullable(),
})
export type PhotoCheck = z.infer<typeof checkSchema>

const photoSchema = z.object({
  id: z.string(), viewpointId: z.string(), reportState: z.enum(REPORT_STATES), takenBy: text, takenAt: text, syncedAt: text,
  location: locationSchema, accuracyMetres: amount,
  distanceMetres: amount, nearestPoint: locationSchema, // from the building, or the nearest part of the road
  checks: z.array(checkSchema).nullable(), // [] is "nothing found", null is "not run"
})
export type ReviewPhoto = z.infer<typeof photoSchema>

const viewpointSchema = z.object({ id: z.string(), name: text, current: photoSchema.nullable(), lastAccepted: photoSchema.nullable() })
export type ReviewViewpoint = z.infer<typeof viewpointSchema>

const valuesSchema = z.object({
  reportedAt: text, stage: text, progressPercent: z.number().min(0).max(100).nullable(), expenditure: z.string().regex(MONEY_PATTERN).nullable(),
  workDone: text, bottleneck: text, nextAction: text,
  quantities: z.array(z.object({ item: z.string(), done: amount, planned: amount, unit: text })),
})
export type ReportValues = z.infer<typeof valuesSchema>

export const reviewSchema = z.object({
  id: z.string(), state: z.enum(REPORT_STATES), week: z.object({ from: text, to: text }).nullable(),
  submittedBy: z.object({ id: z.string(), name: text }), syncedAt: text,
  work: z.object({
    id: z.string(), name: text, layer: z.enum(['roads', 'structures']), type: text, villages: z.array(z.string()), mandal: text,
    status: z.enum(WORK_STATUSES).nullable(), geometry: z.custom<Geometry>(isGeometry).nullable(),
  }),
  report: valuesSchema, lastAccepted: valuesSchema.nullable(), viewpoints: z.array(viewpointSchema),
  decision: z.object({ result: z.enum(['Accepted', 'Returned']), decidedBy: text, decidedAt: text, reason: text, deadline: text }).nullable(),
  canDecide: z.boolean(),
})
export type Review = z.infer<typeof reviewSchema>

/** Why this person cannot decide now, or null when they can. The server checks the same again. */
export function whyNotDecide({ state, submittedBy, canDecide }: Pick<Review, 'state' | 'submittedBy' | 'canDecide'>, userId: string): string | null {
  if (state === 'Pending sync') return 'This report is still being sent from the phone. It can be decided once everything has arrived.'
  if (submittedBy.id === userId) return 'You submitted this report, so another officer must review it.'
  return canDecide ? null : 'Your role or area does not allow a decision on this report.'
}

// ---- Photos

/** Only two photos of the SAME viewpoint, and an earlier one that was accepted, may stand side by side. */
export function pairOf({ id, current, lastAccepted }: ReviewViewpoint): { now: ReviewPhoto | null; before: ReviewPhoto | null; refused: string | null } {
  const now = current?.viewpointId === id ? current : null
  const isRight = lastAccepted?.viewpointId === id && lastAccepted.reportState === 'Accepted' && lastAccepted.id !== current?.id
  const refused = [
    current && !now && 'This week’s photo belongs to another viewpoint, so it is not shown here.',
    lastAccepted && !isRight && 'The earlier photo is not an accepted photo of this viewpoint, so it is not shown here.',
  ].filter(Boolean).join(' ')
  return { now, before: isRight ? lastAccepted : null, refused: refused || null }
}

const indianDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
/** Calendar days in India from one time to another. null when a date is missing or not readable. */
export function daysBetween(from: string | null, to: string | null): number | null {
  const [start, end] = [from, to].map((value) => (value ? parseDate(value) : null))
  return start && end ? Math.round((Date.parse(indianDay.format(end)) - Date.parse(indianDay.format(start))) / 86_400_000) : null
}
export function gapText(before: ReviewPhoto, now: ReviewPhoto): string {
  const days = daysBetween(before.takenAt, now.takenAt)
  if (days === null) return 'Gap between the photos: not recorded'
  if (days < 0) return `The “last accepted” photo is dated ${daysWord(-days)} after this week’s photo. Check the phone’s date.`
  return `Gap between the photos: ${daysWord(days)}`
}
const daysWord = (days: number) => `${formatNumber(days)} ${days === 1 ? 'day' : 'days'}`

// ---- Changes since the last accepted report

export interface Change { text: string; isLower: boolean }
const change = (words: string, isLower = false): Change => ({ text: words, isLower })
const UNKNOWN = change('Cannot be compared, a value is not recorded')
const SAME = change('No change')

export function textChange(now: string | null, before: string | null): Change {
  if (!now?.trim() || !before?.trim()) return now?.trim() || before?.trim() ? UNKNOWN : change('Not recorded in either report')
  return now.trim() === before.trim() ? SAME : change('Changed')
}
export function numberChange(now: number | null, before: number | null, unit: string): Change {
  if (now === null || before === null) return UNKNOWN
  const difference = Number((now - before).toFixed(3)) // 2.4 - 2.1 is 0.3, not 0.2999…
  if (difference === 0) return SAME
  return change(`${formatNumber(Math.abs(difference))}${unit && ` ${unit}`} ${difference > 0 ? 'more' : 'less'}`, difference < 0)
}
export function moneyChange(now: string | null, before: string | null): Change {
  if (now === null || before === null) return UNKNOWN
  const difference = sumMoney([now], [before])
  if (isZero(difference)) return SAME
  const isLower = difference.startsWith('-')
  return change(`${formatMoney(difference.replace('-', ''))} ${isLower ? 'less' : 'more'}`, isLower)
}

type Quantity = ReportValues['quantities'][number]
/** Every item of both reports, so one that was left out this week is seen. */
export function pairQuantities(now: readonly Quantity[], before: readonly Quantity[]): { item: string; now: Quantity | null; before: Quantity | null; change: Change }[] {
  const find = (list: readonly Quantity[], item: string) => list.find((quantity) => quantity.item === item) ?? null
  return [...new Set([...now, ...before].map(({ item }) => item))].map((item) => {
    const pair = { item, now: find(now, item), before: find(before, item) }
    const words = !pair.now ? change('Left out of this report', true) : !pair.before ? change('New in this report')
      : pair.now.unit !== pair.before.unit ? change('Cannot be compared, the unit is different')
        : numberChange(pair.now.done, pair.before.done, pair.now.unit ?? '')
    return { ...pair, change: words }
  })
}
