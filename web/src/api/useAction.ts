import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from './client'
import { ApiError } from './errors'

/** Sends an action, then loads again what it may have changed. The page shows only what the server has stored. */
export function useAction(path: string, refresh: readonly QueryKey[], onConflict?: () => void) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: (body: unknown) => request(path, { method: 'POST', body, schema: z.unknown() }),
    // Told to the page, because the form may be gone once the list has loaded again.
    onError: (error) => { if (error instanceof ApiError && error.kind === 'conflict') onConflict?.() },
    // Also after a refusal: someone else may have changed the record first.
    onSettled: () => Promise.all(refresh.map((queryKey) => cache.invalidateQueries({ queryKey }))),
  })
}
