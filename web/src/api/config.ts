import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from './client'

// /config also holds GPS limits. They are added here when a screen uses them.
const configSchema = z.object({
  releaseVersion: z.string().nullable(),
  cutOffDate: z.string().nullable(),
  // The current reporting week. It may start on any day, so its two dates come from here.
  reportingWeek: z.object({ from: z.string().nullish(), to: z.string().nullish() }).nullish(),
})

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: ({ signal }) => request('/config', { schema: configSchema, signal }) })
