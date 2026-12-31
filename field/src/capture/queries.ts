import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '../session/SessionProvider'
import type { PhotoRecord } from './model'

export function usePhotos() {
  const { user, store } = useSession()
  return useQuery({ queryKey: [user.id, 'photos'], queryFn: () => store.listPhotos() })
}
export function useLimits() {
  const { user, store } = useSession()
  return useQuery({ queryKey: [user.id, 'round', 'limits'], queryFn: () => store.getLimits() })
}
export function useSavePhoto() {
  const { user, store } = useSession()
  const cache = useQueryClient()
  return async (record: PhotoRecord, bytes: Uint8Array) => {
    await store.addPhoto(record, bytes)
    await cache.invalidateQueries({ queryKey: [user.id, 'photos'] })
  }
}
