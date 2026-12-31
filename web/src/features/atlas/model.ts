// The atlas data, and THE one place where a view becomes a query.
import { z } from 'zod'
import { ACCESS_STATES, EXISTING_LABEL, WORK_STATUSES } from '../../lib/words'

export const LAYERS = ['habitations', 'roads', 'structures'] as const
export type Layer = (typeof LAYERS)[number]
export const LAYER_LABELS: Record<Layer, string> = { habitations: 'Habitations', roads: 'Roads', structures: 'Structures' }

export const FILTERS = [
  { name: 'mandal', label: 'Mandal' }, { name: 'gp', label: 'Gram panchayat' }, { name: 'department', label: 'Department' },
  { name: 'workType', label: 'Work type' }, { name: 'grant', label: 'Grant' }, { name: 'year', label: 'Year' },
  { name: 'contractor', label: 'Contractor' }, { name: 'officer', label: 'Officer' }, { name: 'status', label: 'Status' },
  { name: 'access', label: 'Road access' },
] as const
export const FLAGS = [
  { name: 'noLinkedWork', label: 'No linked work' }, { name: 'noRoadWork', label: 'No road work' },
] as const
type FilterName = (typeof FILTERS)[number]['name']

export interface AtlasView {
  filters: Record<string, string>
  layers: readonly Layer[]
}

export function readView(params: URLSearchParams): AtlasView {
  const filters: Record<string, string> = {}
  for (const { name } of FILTERS) {
    const value = params.get(name)
    if (value) filters[name] = value
  }
  for (const { name } of FLAGS) if (params.get(name) === 'true') filters[name] = 'true'
  const asked = params.get('layers')?.split(',')
  const layers = LAYERS.filter((layer) => asked?.includes(layer))
  return { filters, layers: layers.length > 0 ? layers : LAYERS }
}

/** The map, the count, the list and the export all build their query here, so they ask for the same records. */
export const buildQuery = ({ filters, layers }: AtlasView): string =>
  new URLSearchParams({ ...filters, layers: layers.join(',') }).toString()

// ---- Replies

const recordFields = {
  id: z.string(),
  name: z.string().nullable(),
  type: z.string().nullable(),
  villages: z.array(z.string()).nullable(),
  gp: z.string().nullable(),
  mandal: z.string().nullable(),
  status: z.enum([...WORK_STATUSES, EXISTING_LABEL]).nullable(),
  sourceStatus: z.string().nullable(),
  access: z.enum(ACCESS_STATES).nullable(),
  workId: z.string().nullable(), // null: not a work, such as an existing building
}
export const recordSchema = z.object({ layer: z.enum(LAYERS), ...recordFields })
export type AtlasRecord = z.infer<typeof recordSchema>
export const keyOf = ({ layer, id }: Pick<AtlasRecord, 'layer' | 'id'>) => `${layer}:${id}`

const count = z.number().int().nonnegative()
export const summarySchema = z.object({ total: count, mapped: count, unmapped: count })

export const recordPageSchema = z.object({ items: z.array(recordSchema), total: count, nextCursor: z.string().nullable() })

const optionSchema = z.object({ value: z.string(), label: z.string().nullable(), mandal: z.string().nullish() })
export type Option = z.infer<typeof optionSchema>
const optionList = z.array(optionSchema).nullish()
export const optionsSchema = z.object({
  mandal: optionList, gp: optionList, department: optionList, workType: optionList, grant: optionList,
  year: optionList, contractor: optionList, officer: optionList, status: optionList, access: optionList,
  passability: optionList, // not a filter: the choices for a damage record
} satisfies Record<FilterName | 'passability', typeof optionList>)
export type Options = z.infer<typeof optionsSchema>

type Position = [longitude: number, latitude: number]
export type Geometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'MultiLineString'; coordinates: Position[][] }

// Written as plain loops, because the road layer holds very many points.
const isPosition = (value: unknown): value is Position =>
  Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1]) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90
const isLine = (value: unknown): value is Position[] => Array.isArray(value) && value.length > 1 && value.every(isPosition)
export function isGeometry(value: unknown): value is Geometry {
  if (typeof value !== 'object' || value === null || !('type' in value) || !('coordinates' in value)) return false
  const { type, coordinates } = value
  if (type === 'Point') return isPosition(coordinates)
  if (type === 'LineString') return isLine(coordinates)
  return type === 'MultiLineString' && Array.isArray(coordinates) && coordinates.length > 0 && coordinates.every(isLine)
}
export const mapSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(z.object({ type: z.literal('Feature'), geometry: z.custom<Geometry>(isGeometry), properties: recordSchema })),
})
export type AtlasMapData = z.infer<typeof mapSchema>
export type AtlasFeature = AtlasMapData['features'][number]

export const searchSchema = z.object({
  items: z.array(z.object({ kind: z.enum(['village', 'work', 'road', 'building']), ...recordFields })),
})
export type SearchItem = z.infer<typeof searchSchema>['items'][number]

/** One line of text for a record, used where only text fits. */
export function titleText(record: Pick<AtlasRecord, 'layer' | 'name' | 'type' | 'villages' | 'id'>): string {
  if (record.name?.trim()) return record.name
  if (record.layer !== 'roads') return `Name not recorded · ID: ${record.id}`
  return `Road name not recorded · ${record.type ?? 'Type not recorded'} · ${record.villages?.join(', ') || 'Village not recorded'} · ID: ${record.id}`
}

/** The box around some features: [west, south, east, north]. */
export const boundsOf = (features: readonly AtlasFeature[]) => boundsOfPoints(features.flatMap(({ geometry }) => positionsOf(geometry)))
export const positionsOf = (geometry: Geometry): Position[] =>
  (geometry.type === 'Point' ? [geometry.coordinates] : geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat())

export function boundsOfPoints(points: readonly Position[]): [number, number, number, number] | null {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    west = Math.min(west, x); east = Math.max(east, x)
    south = Math.min(south, y); north = Math.max(north, y)
  }
  return west <= east ? [west, south, east, north] : null
}
