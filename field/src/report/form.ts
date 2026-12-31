// The weekly report: what is typed, what is still missing, and what is sent.
import { z } from 'zod'
import type { PhotoRecord } from '../capture/model'
import type { Work } from '../round/model'
import type { t } from '../strings'

/** "Handed over" is not here: a transfer needs its own document and is not done in a weekly report. */
export const REPORT_STATUSES = ['Not started', 'In progress', 'Halted', 'Completed, handover pending'] as const
export const STEPS = ['photos', 'status', 'details', 'check'] as const
export type Step = (typeof STEPS)[number]

/** Kept as typed, also when it is not right yet. */
export const formSchema = z.object({
  step: z.enum(STEPS), status: z.enum(REPORT_STATUSES).nullable(), haltedReason: z.string(), actionOwner: z.string(),
  nothingChanged: z.boolean(), nothingChangedReason: z.string(),
  stage: z.string(), progress: z.string(), progressExplanation: z.string(), expenditure: z.string(),
  /** Amounts for the items of the plan, by item name. */
  done: z.record(z.string(), z.string()), own: z.array(z.object({ item: z.string(), unit: z.string(), done: z.string() })),
  workDone: z.string(), bottleneck: z.string(), nextAction: z.string(), nextVisitDate: z.string(),
})
export type Form = z.infer<typeof formSchema>
export const emptyForm: Form = {
  step: 'photos', status: null, haltedReason: '', actionOwner: '', nothingChanged: false, nothingChangedReason: '', stage: '', progress: '', progressExplanation: '', expenditure: '',
  done: {}, own: [], workDone: '', bottleneck: '', nextAction: '', nextVisitDate: '',
}
export interface Draft { clientReportUuid: string; workId: string; form: Form }

const text = z.string().nullable()
/** The body of POST /field/reports. Fixed when the report is saved: every retry sends exactly this. */
export const payloadSchema = z.object({
  clientReportUuid: z.string(), workId: z.string(), correctsReportId: text, savedAt: z.string(), appVersion: text,
  status: z.enum(REPORT_STATUSES), haltedReason: text, actionOwner: text, nothingChanged: z.boolean(), nothingChangedReason: text,
  stage: text, progressPercent: z.number().nullable(), progressExplanation: text, expenditure: text,
  quantities: z.array(z.object({ item: z.string(), done: z.number(), planned: z.number().nullable(), unit: text })),
  workDone: text, bottleneck: text, nextAction: text, nextVisitDate: z.string(), clientPhotoUuids: z.array(z.string()),
})
export type ReportPayload = z.infer<typeof payloadSchema>

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/
const AMOUNT = /^\d{1,9}(\.\d{1,3})?$/
const RUPEES = /^\d{1,13}(\.\d{1,2})?$/
const plain = (value: string) => value.trim().replace(/,/g, '')
export function percentOf(value: string): number | null {
  const number = PERCENT.test(value.trim()) ? Number(value) : NaN
  return number <= 100 ? number : null
}
export const isLower = (form: Form, work: Work) => {
  const [now, before] = [percentOf(form.progress), work.lastAccepted?.progressPercent ?? null]
  return now !== null && before !== null && now < before
}

/** A weekly report needs a photo of this week. */
export const FRESH_DAYS = 7
export type Problem = keyof typeof t.report.problems
/** Everything that still stops the report, in the order of the steps. */
export function findProblems(form: Form, work: Work, photos: readonly PhotoRecord[], now: Date, today: string): { step: Step; problem: Problem }[] {
  const list: { step: Step; problem: Problem }[] = []
  const need = (isRight: boolean, step: Step, problem: Problem) => { if (!isRight) list.push({ step, problem }) }
  const has = (value: string) => value.trim() !== ''
  if (photos.length === 0) need(false, 'photos', 'photo')
  else need(photos.some(({ takenAt }) => now.getTime() - Date.parse(takenAt) <= FRESH_DAYS * 86_400_000), 'photos', 'freshPhoto')
  need(form.status !== null, 'status', 'status')
  if (form.status === 'Halted') {
    need(has(form.haltedReason), 'status', 'haltedReason')
    need(has(form.actionOwner), 'status', 'actionOwner')
  }
  if (form.nothingChanged) need(has(form.nothingChangedReason), 'status', 'nothingChangedReason')
  else {
    need(has(form.stage), 'details', 'stage')
    need(percentOf(form.progress) !== null, 'details', 'progress')
    if (isLower(form, work)) need(has(form.progressExplanation), 'details', 'progressExplanation')
    need(!has(form.expenditure) || RUPEES.test(plain(form.expenditure)), 'details', 'expenditure')
    const amounts = [...work.quantityItems.map(({ item }) => form.done[item] ?? ''), ...form.own.map(({ done }) => done)]
    need(amounts.every((value) => !has(value) || AMOUNT.test(plain(value))), 'details', 'quantity')
    const names = [...work.quantityItems.map(({ item }) => item), ...form.own.filter((row) => has(row.item) || has(row.done)).map(({ item }) => item.trim())]
    need(form.own.every(({ item, unit, done }) => (!has(item) && !has(done)) || (has(item) && has(unit) && has(done))) && new Set(names).size === names.length, 'details', 'ownQuantity')
    need(has(form.workDone), 'details', 'workDone')
    need(has(form.bottleneck), 'details', 'bottleneck')
  }
  need(has(form.nextAction), 'details', 'nextAction')
  need(form.nextVisitDate >= today, 'details', 'nextVisitDate')
  return list
}

/** Call only without problems. What was typed but does not count (such as a halt reason of a running work) is left out. */
export function buildPayload({ clientReportUuid, form }: Draft, work: Work, photos: readonly PhotoRecord[], facts: { savedAt: string; appVersion: string | null; correctsReportId: string | null }): ReportPayload {
  if (!form.status) throw new Error('The status is missing')
  const { nothingChanged } = form
  const filled = (value: string, counts = true) => (counts && value.trim() ? value.trim() : null)
  const isHalted = form.status === 'Halted'
  const quantities = nothingChanged ? [] : [
    ...work.quantityItems.flatMap(({ item, planned, unit }) => (form.done[item]?.trim() ? [{ item, planned, unit, done: Number(plain(form.done[item])) }] : [])),
    ...form.own.filter(({ item }) => item.trim()).map(({ item, unit, done }) => ({ item: item.trim(), planned: null, unit: unit.trim(), done: Number(plain(done)) })),
  ]
  return {
    clientReportUuid, workId: work.id, ...facts, status: form.status,
    haltedReason: filled(form.haltedReason, isHalted), actionOwner: filled(form.actionOwner, isHalted),
    nothingChanged, nothingChangedReason: filled(form.nothingChangedReason, nothingChanged),
    stage: filled(form.stage, !nothingChanged), progressPercent: nothingChanged ? null : percentOf(form.progress), progressExplanation: filled(form.progressExplanation, !nothingChanged && isLower(form, work)),
    expenditure: filled(plain(form.expenditure), !nothingChanged), quantities,
    workDone: filled(form.workDone, !nothingChanged), bottleneck: filled(form.bottleneck, !nothingChanged),
    nextAction: filled(form.nextAction), nextVisitDate: form.nextVisitDate, clientPhotoUuids: photos.map(({ clientPhotoUuid }) => clientPhotoUuid),
  }
}
