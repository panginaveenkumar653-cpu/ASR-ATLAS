import { z } from 'zod'

const text = z.string().nullable()
const metres = z.number().nonnegative().nullable()

export const PROPOSAL_STATES = ['Waiting', 'Approved', 'Rejected'] as const
export const proposalSchema = z.object({
  id: z.string(), name: text, gp: text, mandal: text, households: z.number().int().nonnegative().nullable(), reason: text, state: z.enum(PROPOSAL_STATES),
  location: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), source: z.enum(['device', 'map']), accuracyMetres: metres }).nullable(),
  proposedBy: text, proposedAt: text,
  // The possible duplicates that the proposer saw and called a different place.
  differentFrom: z.array(z.object({ id: z.string(), kind: z.enum(['village', 'proposal']), name: text, gp: text, distanceMetres: metres })), differentReason: text,
  decision: z.object({ note: text, decidedBy: text, decidedAt: text }).nullable(),
  canDecide: z.boolean(),
})
export type Proposal = z.infer<typeof proposalSchema>

export const duplicatesSchema = z.object({
  items: z.array(z.object({ id: z.string(), kind: z.enum(['village', 'proposal']), name: text, gp: text, mandal: text, distanceMetres: metres })),
})
export type Duplicate = z.infer<typeof duplicatesSchema>['items'][number]
export const duplicateKey = ({ kind, id }: Pick<Duplicate, 'kind' | 'id'>) => `${kind}:${id}`

export interface Spot { latitude: number; longitude: number; source: 'device' | 'map'; accuracyMetres: number | null }
export const spotText = ({ source, accuracyMetres }: Pick<Spot, 'source' | 'accuracyMetres'>) =>
  (source === 'map' ? 'Point placed on the map' : `This device’s location${accuracyMetres === null ? ', accuracy not recorded' : `, within ${Math.round(accuracyMetres)} m`}`)

/** What the duplicate check depends on. When one of these changes, the check must be done again. */
export interface Asked { name: string; gp: string; mandal: string; latitude: number; longitude: number }
