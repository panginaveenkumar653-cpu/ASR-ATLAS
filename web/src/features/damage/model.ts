import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { requestAll } from '../../api/lists'
import { personSchema } from '../../components/PersonLine'
import { isGeometry, titleText, type Geometry } from '../atlas/model'
import type { DamageMark } from '../atlas/MapView'

const text = z.string().nullable()
const metres = z.number().nonnegative().nullable()
const photos = z.array(z.object({ id: z.string(), takenAt: text }))
const spot = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable()

export const DAMAGE_STATES = ['Open', 'Repaired, awaiting check', 'Closed'] as const
export const damageSchema = z.object({
  id: z.string(), state: z.enum(DAMAGE_STATES),
  road: z.object({ id: z.string(), workId: text, name: text, type: text, villages: z.array(z.string()).nullable(), mandal: text }),
  from: spot, to: spot, fromChainageMetres: metres, toChainageMetres: metres,
  geometry: z.custom<Geometry>(isGeometry).nullable(), // the damaged stretch, cut from the road line by the server
  description: text, passability: text, photos, owner: personSchema, deadline: text, isOverdue: z.boolean(), reportedBy: text, reportedAt: text,
  // One row for each repair, with its check. A failed check keeps its row, and the next repair is a new one.
  repairs: z.array(z.object({
    id: z.string(), note: text, photos, repairedBy: z.object({ id: z.string(), name: text }), repairedAt: text,
    check: z.object({ result: z.enum(['Passed', 'Failed']), note: text, checkedBy: text, checkedAt: text }).nullable(),
  })),
  canRepair: z.boolean(), canVerify: z.boolean(),
})
export type Damage = z.infer<typeof damageSchema>

/** The repair that waits for a check, and why this person may not check it. */
export function checkOf({ state, repairs, canVerify }: Pick<Damage, 'state' | 'repairs' | 'canVerify'>, userId: string): { repairId: string; refusal: string | null } | null {
  const repair = repairs.find(({ check }) => check === null)
  if (state !== 'Repaired, awaiting check' || !repair) return null
  return { repairId: repair.id, refusal: repair.repairedBy.id === userId ? 'You repaired this, so another officer must check it.' : canVerify ? null : 'An officer of this area must check the repair.' }
}

/** Such as "km 1.200". */
export const chainageText = (value: number) => `km ${(value / 1000).toFixed(3)}`
export function stretchText({ fromChainageMetres: from, toChainageMetres: to, from: start, to: end }: Pick<Damage, 'from' | 'to' | 'fromChainageMetres' | 'toChainageMetres'>): string | null {
  if (from !== null && to !== null) return `${chainageText(from)} to ${chainageText(to)}`
  return start && end ? `${start.latitude.toFixed(5)}, ${start.longitude.toFixed(5)} to ${end.latitude.toFixed(5)}, ${end.longitude.toFixed(5)}` : null
}
export const roadName = ({ road }: Pick<Damage, 'road'>) => titleText({ ...road, layer: 'roads' })

export const marksOf = (records: readonly Damage[]): DamageMark[] => records.flatMap((record) => (record.geometry
  ? [{ id: record.id, geometry: record.geometry, label: `Road damage: ${record.description ?? 'not described'} · ${record.passability ?? 'Passability not recorded'}` }] : []))

/** Damage that is not closed, for the work file and the atlas. `query` narrows it to a road or to the atlas filters. */
export const useOpenDamage = (query: string, enabled = true) => useQuery({
  queryKey: ['damage', 'open', query], enabled,
  queryFn: ({ signal }) => requestAll(`/damage-records?state=not_closed${query && `&${query}`}`, damageSchema, signal),
})
