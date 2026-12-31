import { useQuery } from '@tanstack/react-query'
import { useSession } from '../session/SessionProvider'

// These read the phone, not the server. So they work without a signal, and the user is part of every key.
export function useRound() {
  const { user, store } = useSession()
  return useQuery({ queryKey: [user.id, 'round'], queryFn: () => store.getRound() })
}
export function useReports() {
  const { user, store } = useSession()
  return useQuery({ queryKey: [user.id, 'reports'], queryFn: () => store.listReports() })
}
/** The works that have a draft. */
export function useDrafts() {
  const { user, store } = useSession()
  return useQuery({ queryKey: [user.id, 'drafts'], queryFn: () => store.draftWorkIds() })
}
export function useSavedPhoto(photoId: string) {
  const { user, store } = useSession()
  return useQuery({ queryKey: [user.id, 'round', 'photo', photoId], queryFn: () => store.getPhoto(photoId) })
}
