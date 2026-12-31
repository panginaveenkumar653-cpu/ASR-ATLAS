import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from '../api/client'

const photoUrlSchema = z.object({ url: z.string().regex(/^(https?:\/\/|\/(?!\/))/) })

/**
 * A photo link works for a short time only. When the picture does not load, one new link is asked for by itself.
 * If that one fails too, the reader decides with Retry.
 */
export function usePhotoLink(photoId: string) {
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['photo', photoId], queryFn: ({ signal }) => request(`/photos/${encodeURIComponent(photoId)}/url`, { schema: photoUrlSchema, signal }),
    staleTime: 4 * 60_000, gcTime: 0, refetchOnWindowFocus: false,
  })
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const hasRenewed = useRef(false)
  const isBroken = error !== null || (data !== undefined && data.url === brokenUrl)
  return {
    url: isBroken ? null : data?.url ?? null,
    hasFailed: isBroken && !isFetching,
    onLoad: () => { hasRenewed.current = false },
    onError: () => {
      setBrokenUrl(data?.url ?? null)
      if (hasRenewed.current) return
      hasRenewed.current = true
      void refetch()
    },
    retry: () => { setBrokenUrl(null); void refetch() },
  }
}
export type PhotoLink = ReturnType<typeof usePhotoLink>
