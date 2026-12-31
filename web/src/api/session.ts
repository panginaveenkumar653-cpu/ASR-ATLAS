import { z } from 'zod'
import { request } from './client'

export const ROLES = ['EA', 'AE_AEE', 'DEE', 'EE', 'DISTRICT_OFFICER', 'ADMIN'] as const
export type Role = (typeof ROLES)[number]

const meSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  role: z.enum(ROLES),
  jurisdiction: z.object({ name: z.string().nullable() }).nullable(),
})
export type Me = z.infer<typeof meSchema>

export const getMe = () => request('/me', { schema: meSchema })
