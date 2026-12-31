import { z } from 'zod'
import { ApiError } from '../../api/errors'
import { personSchema } from '../../components/PersonLine'
import { MONEY_PATTERN } from '../../lib/format'
import { ACCESS_STATES, EXISTING_LABEL } from '../../lib/words'
import { isGeometry, recordSchema, titleText, type Geometry } from '../atlas/model'

export const DISTANCES = [1, 3, 5, 10] as const
export type Km = (typeof DISTANCES)[number]
export const DEFAULT_KM: Km = 5
export const readKm = (params: URLSearchParams): Km => DISTANCES.find((km) => String(km) === params.get('km')) ?? DEFAULT_KM

const text = z.string().nullable()
const metres = z.number().nonnegative()
const count = z.number().int().nonnegative()
const location = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable()
export type Location = NonNullable<z.infer<typeof location>>
/** `route` is drawn as the way there. */
export interface Place { name: string; location: Location; route?: Geometry }

const distance = {
  straightMetres: metres.nullable(),
  roadMetres: metres.nullish(), // shown only when the API sends it
  isVeryFar: z.boolean().nullish(), // the API decides what "very far" means
}
export interface DistanceInfo { straightMetres: number | null; roadMetres?: number | null | undefined; isVeryFar?: boolean | null | undefined }

// ---- GET /habitations/:id. Its three parts are checked one by one, so a fault in one does not hide the others.

export const habitationSchema = z.object({
  id: z.string(), name: text, gp: text, mandal: text, location,
  access: z.enum(ACCESS_STATES).nullable(),
  mapCheck: z.object({ access: z.enum(ACCESS_STATES).nullable(), checkedAt: text }).nullable(),
  accessDecisions: z.array(z.object({ id: z.string(), access: z.enum(ACCESS_STATES), note: text, decidedBy: text, decidedAt: text })),
  canDecideAccess: z.boolean(),
  doliStatus: text,
  nearestRoad: z.object({ name: text, surface: z.string(), ...distance }).nullable(),
  facilities: z.unknown(),
  nearestVillages: z.unknown(),
})
export type Habitation = z.infer<typeof habitationSchema>

export const FACILITY_LABELS = {
  school: 'School', college: 'College', anganwadi: 'Anganwadi', phc: 'PHC', hospital: 'Hospital',
  water_point: 'Water point', police_station: 'Police station', government_office: 'Government office',
} as const
export type FacilityType = keyof typeof FACILITY_LABELS
export const FACILITY_TYPES = Object.keys(FACILITY_LABELS) as FacilityType[]

export const facilitiesSchema = z.array(z.object({
  type: z.enum(FACILITY_TYPES),
  nearest: z.object({ id: z.string(), name: text, village: text, condition: text, location, ...distance }).nullable(), // null: none recorded
}))
export const villagesSchema = z.array(z.object({
  id: z.string(), name: text, gp: text, mandal: text, access: z.enum(ACCESS_STATES).nullable(), location, ...distance,
}))
export type NearVillage = z.infer<typeof villagesSchema>[number]

// ---- GET /habitations/:id/routes. The way along the road lines to the nearest PHC and school.

export const ROUTE_TYPES = ['phc', 'school'] as const satisfies readonly FacilityType[]
export type RouteType = (typeof ROUTE_TYPES)[number]
const lineGeometry = z.custom<Geometry>((value) => isGeometry(value) && value.type !== 'Point')
export const routesSchema = z.object({
  items: z.array(z.object({
    type: z.enum(ROUTE_TYPES),
    facilityId: z.string(), // the same facility as in `facilities`, or the two distances would be about two places
    route: z.discriminatedUnion('state', [
      z.object({ state: z.literal('connected'), roadMetres: metres, startGapMetres: metres.nullable(), geometry: lineGeometry }),
      z.object({ state: z.literal('not_connected') }),
    ]).nullable(), // null: not worked out yet
  })),
})
export type Routes = z.infer<typeof routesSchema>['items']
export type Route = Routes[number]['route']

/** Checks one part of a reply. The caller shows the error in that part's own section. */
export function readPart<T>(schema: z.ZodType<T>, value: unknown): { data: T; error: null } | { data: null; error: ApiError } {
  const result = schema.safeParse(value)
  return result.success ? { data: result.data, error: null } : { data: null, error: new ApiError('badReply') }
}

// ---- GET /habitations/:id/nearby?km=

const person = personSchema
export const PEOPLE = { contractor: 'Contractor', ea: 'EA', aeAee: 'AE/AEE', dee: 'DEE', ee: 'EE' } as const

export const nearbyItemSchema = recordSchema.extend({
  relation: z.enum(['linked', 'nearby']),
  department: text,
  progressPercent: z.number().min(0).max(100).nullable(),
  cost: z.string().regex(MONEY_PATTERN).nullable(),
  isOverdue: z.boolean(),
  lastUpdateAt: text,
  ...distance,
  people: z.object({ contractor: person, ea: person, aeAee: person, dee: person, ee: person }),
  geometry: z.custom<Geometry>(isGeometry).nullable(),
})
export type NearbyItem = z.infer<typeof nearbyItemSchema>

/** One point to mark a work with: the middle point of a road, or the building itself. */
export function placeOf(item: NearbyItem): Place | null {
  const { geometry } = item
  if (!geometry) return null
  const points = geometry.type === 'Point' ? [geometry.coordinates] : geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat()
  const [longitude, latitude] = points[Math.floor(points.length / 2)] ?? []
  return longitude === undefined || latitude === undefined ? null : { name: titleText(item), location: { latitude, longitude } }
}

/** The parts of the status graph. Halted and not started also have a pattern: a colour-blind person may confuse the two. */
export const GROUPS = [
  { key: 'completed', label: 'Completed', colour: 'brand' },
  { key: 'inProgress', label: 'In progress', colour: 'in-progress' },
  { key: 'halted', label: 'Halted', colour: 'halted' },
  { key: 'notStarted', label: 'Not started', colour: 'not-started' },
  { key: 'existing', label: EXISTING_LABEL, colour: 'existing' },
  { key: 'notRecorded', label: 'Status not recorded', colour: 'other-road' },
] as const
export type Group = (typeof GROUPS)[number]['key']

export const nearbyPageSchema = z.object({
  counts: z.object({ completed: count, inProgress: count, halted: count, notStarted: count, existing: count, notRecorded: count } satisfies Record<Group, typeof count>),
  items: z.array(nearbyItemSchema),
  total: count,
  nextCursor: z.string().nullable(),
})
export type Counts = z.infer<typeof nearbyPageSchema>['counts']
export interface Nearby { counts: Counts; items: NearbyItem[]; total: number }

export function groupOf({ status }: Pick<NearbyItem, 'status'>): Group {
  switch (status) {
    case 'In progress': return 'inProgress'
    case 'Completed, handover pending': case 'Handed over': return 'completed'
    case 'Halted': return 'halted'
    case 'Not started': return 'notStarted'
    case EXISTING_LABEL: return 'existing'
    case null: return 'notRecorded'
  }
}

/** The graph uses the API's counts. This checks them against the list, part by part. */
export function countsAgree({ counts, items, total }: Nearby): boolean {
  const sum = GROUPS.reduce((all, { key }) => all + counts[key], 0)
  return sum === total && total === items.length && GROUPS.every(({ key }) => counts[key] === items.filter((item) => groupOf(item) === key).length)
}

/** Halted and overdue works first, then the nearest. An unknown distance goes last in its group. */
export const urgentFirst = (items: readonly NearbyItem[]): NearbyItem[] => {
  const isUrgent = (item: NearbyItem) => item.status === 'Halted' || item.isOverdue
  return [...items].sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)) || (a.straightMetres ?? Infinity) - (b.straightMetres ?? Infinity) || a.id.localeCompare(b.id))
}

// ---- GET /habitations/:id/timeline and GET /photos/:id/url

export const timelinePageSchema = z.object({
  items: z.array(z.object({
    id: z.string(), happenedAt: text, engineer: text, workId: text, workName: text, note: text,
    reportState: z.enum(['Pending sync', 'Reported, awaiting review', 'Accepted', 'Returned']).nullable(),
    photos: z.array(z.object({ id: z.string(), takenAt: text, viewpoint: text })),
  })),
  total: count,
  nextCursor: z.string().nullable(),
})
export type Visit = z.infer<typeof timelinePageSchema>['items'][number]
