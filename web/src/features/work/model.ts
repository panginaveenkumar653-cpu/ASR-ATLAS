import { z } from 'zod'
import { personSchema } from '../../components/PersonLine'
import { MONEY_PATTERN } from '../../lib/format'
import { isZero, sumMoney } from '../../lib/money'
import { ACCESS_STATES, WORK_STATUSES, type WorkStatus } from '../../lib/words'
import { isGeometry, type Geometry } from '../atlas/model'

const text = z.string().nullable()
const money = z.string().regex(MONEY_PATTERN).nullable()
const percent = z.number().min(0).max(100).nullable()
const amount = z.number().nonnegative().nullable()

// ---- GET /works/:id

const issueSchema = z.object({
  id: z.string(), reason: text, owner: personSchema, openedAt: text, dueDate: text, daysOpen: z.number().int().nonnegative().nullable(), isOverdue: z.boolean(),
  status: z.enum(['open', 'closed']), closedAt: text, closedBy: text, closureProof: text, canClose: z.boolean(),
})
export type Issue = z.infer<typeof issueSchema>

export const workSchema = z.object({
  id: z.string(), originalId: text, name: text, layer: z.enum(['roads', 'structures']), type: text, department: text,
  status: z.enum(WORK_STATUSES).nullable(), sourceStatus: text,
  villages: z.array(z.object({
    id: z.string(), name: text, gp: text, mandal: text, access: z.enum(ACCESS_STATES).nullable(), location: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable(),
  })),
  geometry: z.custom<Geometry>(isGeometry).nullable(),
  scope: text,
  // Only what a reviewer has accepted. Reports that wait for review are not in here.
  accepted: z.object({ stage: text, progressPercent: percent, updatedAt: text, quantities: z.array(z.object({ item: z.string(), done: amount, planned: amount, unit: text })) }).nullable(),
  actionOwner: personSchema,
  grant: z.object({ name: text, reference: text, year: text }).nullable(),
  sanction: z.object({ reference: text, date: text, amount: money }).nullable(),
  agreement: z.object({ reference: text, date: text, value: money }).nullable(),
  contractor: personSchema,
  dates: z.object({
    start: text, originalTarget: text, completed: text,
    extensions: z.array(z.object({ id: z.string(), newTarget: text, approvedAt: text, approvedBy: text, reference: text, reason: text })),
  }),
  issues: z.array(issueSchema),
  handover: z.object({ documentReference: text, handoverDate: text, recordedBy: text, recordedAt: text }).nullable(),
  fieldNotes: z.object({ text, extracted: z.array(z.object({ id: z.string(), label: z.string(), value: text, isVerified: z.boolean(), verifiedBy: text, verifiedAt: text })) }).nullable(),
  actions: z.object({ canAddIssue: z.boolean(), canRecordHandover: z.boolean(), issueOwners: z.array(z.object({ id: z.string(), name: text, role: text })) }),
})
export type Work = z.infer<typeof workSchema>

const hasDocument = ({ handover }: Pick<Work, 'handover'>) => Boolean(handover?.documentReference?.trim() && handover.handoverDate)

/**
 * Finished is not the same as handed over. Without a transfer document, a finished work is "Completed, handover pending",
 * whatever its status field says. A difference is shown to the reader, never hidden.
 */
export function statusOf(work: Pick<Work, 'status' | 'accepted' | 'handover'>): { status: WorkStatus | null; differs: boolean } {
  const isFinished = work.accepted?.progressPercent === 100 || work.status === 'Handed over'
  const status = isFinished && !hasDocument(work) ? 'Completed, handover pending' : work.status
  return { status, differs: status !== work.status }
}

/** Open ones, the longest open first. */
export const openIssues = (issues: readonly Issue[]) => issues.filter(({ status }) => status === 'open').sort((a, b) => (b.daysOpen ?? -1) - (a.daysOpen ?? -1))

// ---- GET /works/:id/money

const billSchema = z.object({
  id: z.string(), number: text, date: text, certifiedAmount: money, netPassed: money, desk: text,
  payments: z.array(z.object({ id: z.string(), reference: text, date: text, amount: money })).nullable(), // [] is "none made", null is "not recorded"
})
export type Bill = z.infer<typeof billSchema>
export const moneySchema = z.object({
  bills: z.array(billSchema),
  uncertifiedClaims: z.array(z.object({ id: z.string(), reference: text, date: text, amount: money, desk: text })),
})
export type WorkMoney = z.infer<typeof moneySchema>

export type Pending = { missing: null; netPassed: string; paid: string; pending: string } | { missing: string[] }

/** Pending certified payment = net amount passed - payments made against that bill. */
export function pendingOf({ netPassed, payments }: Pick<Bill, 'netPassed' | 'payments'>): Pending {
  const missing: string[] = []
  if (netPassed === null) missing.push('net amount passed')
  if (payments === null) missing.push('payments made')
  const amounts: string[] = []
  for (const payment of payments ?? []) {
    if (payment.amount === null) missing.push(`amount of payment ${payment.reference ?? 'without a reference'}`)
    else amounts.push(payment.amount)
  }
  if (netPassed === null || missing.length > 0) return { missing }
  return { missing: null, netPassed, paid: sumMoney(amounts), pending: sumMoney([netPassed], amounts) }
}

export const billName = ({ number, id }: Pick<Bill, 'number' | 'id'>) => (number?.trim() ? `Bill ${number}` : `Bill, number not recorded (ID: ${id})`)

/** The total of all certified bills. Uncertified claims are never part of it. */
export function totalPending(bills: readonly Bill[]): { missing: null; pending: string } | { missing: string[] } {
  const each = bills.map((bill) => ({ bill, result: pendingOf(bill) }))
  const missing = each.flatMap(({ bill, result }) => (result.missing ?? []).map((what) => `${what} of ${billName(bill)}`))
  return missing.length > 0 ? { missing } : { missing: null, pending: sumMoney(each.flatMap(({ result }) => (result.missing === null ? [result.pending] : []))) }
}
export const isOverpaid = (pending: string) => pending.startsWith('-') && !isZero(pending)

// ---- GET /works/:id/officers

export const OFFICER_ROLES = { EA: 'EA', AE_AEE: 'AE/AEE', DEE: 'DEE', EE: 'EE' } as const
export const officerSchema = z.object({
  id: z.string(), role: z.enum(['EA', 'AE_AEE', 'DEE', 'EE']), name: text, phone: text, from: text, to: text, isCurrent: z.boolean(),
})
export type Officer = z.infer<typeof officerSchema>

// ---- GET /works/:id/reports and /works/:id/viewpoints

export const AI_WORDS = {
  visible_progress: 'Visible progress', no_visible_change: 'No visible change', possible_damage: 'Possible damage', cannot_compare: 'Cannot compare',
} as const
const REPORT_STATES = ['Pending sync', 'Reported, awaiting review', 'Accepted', 'Returned'] as const
export const reportSchema = z.object({
  id: z.string(), weekOf: text, reportedAt: text, engineer: text, state: z.enum(REPORT_STATES), stage: text, progressPercent: percent, note: text,
  reviewedBy: text, reviewedAt: text, reviewNote: text,
  comparisons: z.array(z.object({
    id: z.string(), viewpoint: text, result: z.enum(['visible_progress', 'no_visible_change', 'possible_damage', 'cannot_compare']),
    decision: z.object({ decision: text, decidedBy: text, decidedAt: text, note: text }).nullable(),
  })),
})
export type Report = z.infer<typeof reportSchema>
export const isWaiting = ({ state }: Pick<Report, 'state'>) => state === 'Pending sync' || state === 'Reported, awaiting review'

export const viewpointSchema = z.object({
  id: z.string(), name: text, photos: z.array(z.object({ id: z.string(), takenAt: text, reportState: z.enum(REPORT_STATES).nullable() })),
})
export type Viewpoint = z.infer<typeof viewpointSchema>

/** Today in India, as an input of type date needs it. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
