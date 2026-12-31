import type { ReactNode } from 'react'
import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from '../api/client'
import { describeError } from '../api/errors'
import { formatNumber } from '../lib/format'
import { StaleNote } from './Section'
import { EmptyState, ErrorState, Skeleton } from './States'

/** A list from the API, page by page. Its total is the API's own count of the same list. */
export function usePagedList<T>(queryKey: QueryKey, path: string, item: z.ZodType<T>) {
  const schema = z.object({ items: z.array(item), total: z.number().int().nonnegative(), nextCursor: z.string().nullable() })
  const result = useInfiniteQuery({
    queryKey, initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => request(pageParam ? `${path}${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(pageParam)}` : path, { schema, signal }),
    getNextPageParam: (page) => page.nextCursor,
  })
  return { ...result, items: result.data?.pages.flatMap((page) => page.items) ?? [], total: result.data?.pages.at(-1)?.total ?? null }
}
export type PagedResult<T> = Omit<ReturnType<typeof usePagedList<T>>, 'items'> & { items: T[] }

export function PagedList<T extends { id: string }>({ result, label, empty, actions, render }: { result: PagedResult<T>; label: string; empty: string; actions?: ReactNode; render: (item: T) => ReactNode }) {
  const { items, total, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } = result
  if (total === null) return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Skeleton label={`Loading ${label.toLowerCase()}`} lines={6} />
  return (
    <>
      {error && !isFetchNextPageError && <StaleNote onRetry={() => void refetch()} />}
      <div className="my-2 flex flex-wrap items-center gap-x-4 gap-y-2"><p className="font-medium" data-testid="list-total">{formatNumber(total)} {total === 1 ? 'record' : 'records'}</p>{actions}</div>
      {total === 0 ? <EmptyState title="No records">{empty}</EmptyState> : (
        <>
          <ul aria-label={label} className="grid gap-3">{items.map((item) => <li key={item.id} className="min-w-0 rounded border border-line p-3">{render(item)}</li>)}</ul>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p role="status">Showing {formatNumber(items.length)} of {formatNumber(total)}</p>
            {isFetchNextPageError && <p role="alert" className="text-sm text-halted">{describeError(error).title}.</p>}
            {hasNextPage && <button type="button" className="btn" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>{isFetchingNextPage ? 'Loading…' : 'Show more'}</button>}
          </div>
        </>
      )}
    </>
  )
}

/** Shown on the page itself, because the record may have left the list. */
export const ConflictNote = ({ onClose }: { onClose: () => void }) => (
  <p role="alert" className="my-2 flex flex-wrap items-center gap-2 rounded border border-halted px-3 py-1 font-medium">Your entry was not saved, because another officer changed this record first. The list now shows what is stored.<button type="button" className="btn" onClick={onClose}>Hide</button></p>
)
