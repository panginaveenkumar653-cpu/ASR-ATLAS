import { z } from 'zod'
import { personSchema } from '../../components/PersonLine'
import { MONEY_PATTERN } from '../../lib/format'
import { EXISTING_LABEL, WORK_STATUSES } from '../../lib/words'

/** The six queues, in the order shown. `unit` says what one number counts. The API decides what belongs in each. */
export const QUEUES = [
  { name: 'missing-reports', label: 'Missing reports', unit: ['missed visit', 'missed visits'] },
  { name: 'delayed-works', label: 'Delayed works', unit: ['work', 'works'] },
  { name: 'stalled-works', label: 'Stalled works', unit: ['work', 'works'] },
  { name: 'unpaid-bills', label: 'Unpaid certified bills', unit: ['bill', 'bills'] },
  { name: 'returned-reports', label: 'Returned reports', unit: ['report', 'reports'] },
  { name: 'awaiting-handover', label: 'Completed works awaiting handover', unit: ['work', 'works'] },
] as const
export type QueueName = (typeof QUEUES)[number]['name']
const QUEUE_NAMES = QUEUES.map(({ name }) => name)
/** "works" is every work, optionally of one status. It is opened from the status and mandal figures. */
export type ListName = QueueName | 'works'
export const NO_STATUS = 'none'

export interface OpenList { name: ListName; workStatus: string | null }

/** Reads which list the address asks for. An unknown name opens the dashboard. */
export function readList(params: URLSearchParams): OpenList | null {
  const name = [...QUEUE_NAMES, 'works' as const].find((known) => known === params.get('list'))
  if (!name) return null
  const status = params.get('workStatus')
  return { name, workStatus: name === 'works' && status && (status === NO_STATUS || WORK_STATUSES.some((known) => known === status)) ? status : null }
}

export function listTitle({ name, workStatus }: OpenList): string {
  if (name !== 'works') return QUEUES.find((queue) => queue.name === name)?.label ?? name
  return workStatus === null ? 'All works' : `Works: ${workStatus === NO_STATUS ? 'Status not recorded' : workStatus}`
}

/**
 * THE one place where filters become a query. The figures, the opened list and its export all start from it, so they
 * ask for the same records.
 */
export const filterQuery = (filters: Readonly<Record<string, string>>, list?: OpenList) =>
  new URLSearchParams({ ...filters, ...(list?.workStatus && { workStatus: list.workStatus }) }).toString()
export const exportQuery = (filters: Readonly<Record<string, string>>, list: OpenList) => {
  const query = filterQuery(filters, list)
  return `queue=${list.name}${query && `&${query}`}`
}

/** The address of a list. It keeps the filters that are on, and adds the mandal of a table row. */
export function listAddress(filters: Readonly<Record<string, string>>, name: ListName, extra: { workStatus?: string; mandal?: string } = {}): string {
  const { workStatus, mandal } = extra
  const next: Record<string, string> = { ...filters }
  // A GP belongs to one mandal, and the row already counts only what matches it.
  if (mandal !== undefined) next.mandal = mandal
  return `/dashboard?${new URLSearchParams({ ...next, list: name, ...(workStatus !== undefined && { workStatus }) })}`
}

// ---- Replies

const text = z.string().nullable()
const count = z.number().int().nonnegative()
const queueCounts = z.object({
  'missing-reports': count, 'delayed-works': count, 'stalled-works': count, 'unpaid-bills': count, 'returned-reports': count, 'awaiting-handover': count,
} satisfies Record<QueueName, typeof count>)

export const figuresSchema = z.object({
  queues: z.array(z.object({ name: z.enum(QUEUE_NAMES), count, oldestDays: count.nullable(), oldestOwner: text, rule: text })),
  totalWorks: count,
  statuses: z.array(z.object({ status: z.enum(WORK_STATUSES).nullable(), count })),
  mandals: z.array(z.object({ value: z.string(), label: text, works: count, queues: queueCounts })),
}).refine(({ queues }) => QUEUE_NAMES.every((name) => queues.filter((queue) => queue.name === name).length === 1), 'each queue once')
  .refine(({ statuses }) => WORK_STATUSES.every((name) => statuses.filter(({ status }) => status === name).length === 1), 'each status once, also with 0') // a left-out status must not look like 0
export type Figures = z.infer<typeof figuresSchema>

export const rowSchema = z.object({
  id: z.string(), workId: z.string(), layer: z.enum(['roads', 'structures']), name: text, type: text, villages: z.array(z.string()).nullable(), mandal: text,
  status: z.enum([...WORK_STATUSES, EXISTING_LABEL]).nullable(), sourceStatus: text,
  reason: text, owner: personSchema, daysOverdue: count.nullable(), nextAction: text,
  // Missing reports: the missed week, and who is assigned today. `owner` is the person of that week.
  week: z.object({ from: z.string(), to: z.string() }).nullish(), assignedNow: personSchema.optional(),
  // Unpaid certified bills.
  bill: z.object({ number: text, pending: z.string().regex(MONEY_PATTERN).nullable() }).nullish(),
})
export type Row = z.infer<typeof rowSchema>
export const rowPageSchema = z.object({ items: z.array(rowSchema), total: count, nextCursor: z.string().nullable() })

/** The number on the dashboard for an opened list, to compare with the list's own total. */
export function expectedTotal(figures: Figures, { name, workStatus }: OpenList): number | null {
  if (name !== 'works') return figures.queues.find((queue) => queue.name === name)?.count ?? null
  if (workStatus === null) return figures.totalWorks
  return figures.statuses.find(({ status }) => (status ?? NO_STATUS) === workStatus)?.count ?? null
}
