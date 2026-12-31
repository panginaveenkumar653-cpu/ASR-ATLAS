import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from '../../api/client'
import type { AccessState } from '../../lib/words'
import { habitationSchema, nearbyPageSchema, routesSchema, timelinePageSchema, type Km, type Nearby } from './model'

const base = (id: string) => `/habitations/${encodeURIComponent(id)}`
const after = (cursor: string | null) => (cursor ? `cursor=${encodeURIComponent(cursor)}` : '')

export const useHabitation = (id: string | null) =>
  useQuery({ queryKey: ['habitation', id], enabled: id !== null, queryFn: ({ signal }) => request(base(id ?? ''), { schema: habitationSchema, signal }) })

export const useRoutes = (id: string) =>
  useQuery({ queryKey: ['habitation', id, 'routes'], queryFn: async ({ signal }) => (await request(`${base(id)}/routes`, { schema: routesSchema, signal })).items })

/** The graph, the list and the map all use this one reply, so they change together. */
export const useNearby = (id: string, km: Km) => useQuery({
  queryKey: ['habitation', id, 'nearby', km],
  queryFn: async ({ signal }): Promise<Nearby> => {
    const load = (cursor: string | null) => request(`${base(id)}/nearby?km=${km}${cursor ? `&${after(cursor)}` : ''}`, { schema: nearbyPageSchema, signal })
    const first = await load(null)
    const items = [...first.items]
    // The list is sorted and filtered here, so it needs every page.
    for (let cursor = first.nextCursor; cursor && items.length < first.total;) {
      const page = await load(cursor)
      items.push(...page.items)
      cursor = page.items.length > 0 ? page.nextCursor : null
    }
    return { counts: first.counts, total: first.total, items }
  },
})

export const useTimeline = (id: string) => useInfiniteQuery({
  queryKey: ['habitation', id, 'timeline'],
  initialPageParam: null as string | null,
  queryFn: ({ signal, pageParam }) => request(`${base(id)}/timeline?${after(pageParam)}`.replace(/\?$/, ''), { schema: timelinePageSchema, signal }),
  getNextPageParam: (page) => page.nextCursor,
})

export function useDecideAccess(id: string) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: (body: { access: AccessState; note: string }) => request(`${base(id)}/access-decision`, { method: 'POST', body, schema: z.unknown() }),
    // Also after a refusal: someone else may have decided first.
    onSettled: () => Promise.all([
      cache.invalidateQueries({ queryKey: ['habitation', id], exact: true }), cache.invalidateQueries({ queryKey: ['atlas'] }),
    ]),
  })
}
