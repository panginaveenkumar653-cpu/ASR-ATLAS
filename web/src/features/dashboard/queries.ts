import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { request } from '../../api/client'
import { figuresSchema, filterQuery, rowPageSchema, type OpenList } from './model'

type Filters = Readonly<Record<string, string>>

/** All figures come in one reply, so queues, statuses and mandals always belong together. */
export function useFigures(filters: Filters) {
  const query = filterQuery(filters)
  return useQuery({ queryKey: ['dashboard', 'figures', query], queryFn: ({ signal }) => request(`/dashboard/queues${query && `?${query}`}`, { schema: figuresSchema, signal }) })
}

export function useQueueList(filters: Filters, list: OpenList) {
  const query = filterQuery(filters, list)
  return useInfiniteQuery({
    queryKey: ['dashboard', 'list', list.name, query],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => {
      const ask = [query, pageParam && `cursor=${encodeURIComponent(pageParam)}`].filter(Boolean).join('&')
      return request(`/dashboard/queues/${list.name}${ask && `?${ask}`}`, { schema: rowPageSchema, signal })
    },
    getNextPageParam: (page) => page.nextCursor,
  })
}
