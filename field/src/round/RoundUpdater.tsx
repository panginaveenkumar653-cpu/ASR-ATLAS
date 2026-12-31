import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSession } from '../session/SessionProvider'
import { useIsOnline } from '../ui/network'
import { updateRound } from './sync'

const UpdateContext = createContext<{ isUpdating: boolean; error: unknown; update: () => void }>({ isUpdating: false, error: null, update: () => {} })
export const useRoundUpdate = () => use(UpdateContext)

/** Updates by itself when there is a signal: at the start, when the signal returns, and after signing in again. */
export default function RoundUpdater({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const { user, client, store, hasExpired } = useSession()
  const isOnline = useIsOnline()
  const running = useRef<typeof client | null>(null)
  const [state, setState] = useState<{ isUpdating: boolean; error: unknown }>({ isUpdating: false, error: null })

  const update = useCallback(() => {
    if (running.current === client) return // two presses make one update
    running.current = client
    setState({ isUpdating: true, error: null })
    const finish = (error: unknown) => {
      if (running.current !== client) return
      running.current = null
      setState({ isUpdating: false, error })
      void cache.invalidateQueries({ queryKey: [user.id, 'round'] })
    }
    updateRound(client, store, () => { if (running.current === client) void cache.invalidateQueries({ queryKey: [user.id, 'round'] }) }).then(() => finish(null), finish)
  }, [cache, client, store, user.id])
  useEffect(() => { if (isOnline && !hasExpired) update() }, [isOnline, hasExpired, update])
  useEffect(() => () => { running.current = null }, []) // logged out: a late end changes nothing

  const value = useMemo(() => ({ ...state, update }), [state, update])
  return <UpdateContext value={value}>{children}</UpdateContext>
}
