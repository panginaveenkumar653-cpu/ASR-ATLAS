import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from '../../api/client'
import { reviewSchema } from './model'

const base = (id: string) => `/reviews/${encodeURIComponent(id)}`
export const useReview = (id: string) => useQuery({ queryKey: ['review', id], queryFn: ({ signal }) => request(base(id), { schema: reviewSchema, signal }) })

export type DecisionBody = { decision: 'accept' } | { decision: 'return'; reason: string; deadline: string }

/** Sends the decision, then loads the report again: also after a refusal, because another officer may have been first. */
export function useDecide(id: string) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: (body: DecisionBody) => request(`${base(id)}/decision`, { method: 'POST', body, schema: z.unknown() }),
    onSettled: () => {
      for (const key of ['work', 'habitation', 'dashboard', 'atlas']) void cache.invalidateQueries({ queryKey: [key] })
      return cache.invalidateQueries({ queryKey: ['review', id] }) // the buttons stay disabled until this has loaded
    },
  })
}
