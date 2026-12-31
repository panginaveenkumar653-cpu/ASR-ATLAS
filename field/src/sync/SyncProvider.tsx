import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { useRoundUpdate } from '../round/RoundUpdater'
import { useSession } from '../session/SessionProvider'
import { useIsOnline } from '../ui/network'
import { createSync, type Sync } from './worker'

const SyncContext = createContext<{ isSyncing: boolean; syncNow: () => void }>({ isSyncing: false, syncNow: () => {} })
export const useSync = () => use(SyncContext)

/** Tries when the app opens or comes to the front, when the signal returns, after signing in, and when asked. */
export default function SyncProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const { user, client, store, hasExpired } = useSession()
  const { update } = useRoundUpdate()
  const isOnline = useIsOnline()
  const [isSyncing, setIsSyncing] = useState(false)
  const now = useRef({ client, update, hasExpired })
  useEffect(() => { now.current = { client, update, hasExpired } }, [client, update, hasExpired])
  const sync = useRef<Sync | null>(null)

  const syncNow = useCallback(() => {
    if (!sync.current || now.current.hasExpired) return
    setIsSyncing(true)
    void sync.current.run().finally(() => setIsSyncing(false))
  }, [])
  useEffect(() => {
    const refresh = () => { void cache.invalidateQueries({ queryKey: [user.id, 'notes'] }); void cache.invalidateQueries({ queryKey: [user.id, 'reports'] }); void cache.invalidateQueries({ queryKey: [user.id, 'photos'] }) }
    const mine = createSync({ store, getClient: () => now.current.client, onChange: refresh, onSent: () => now.current.update() })
    sync.current = mine
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') syncNow() })
    return () => { mine.stop(); app.remove(); sync.current = null }
  }, [cache, store, user.id, syncNow])
  // The first time also without "Online": only the answer of the server counts.
  useEffect(() => { syncNow() }, [isOnline, hasExpired, syncNow])

  const value = useMemo(() => ({ isSyncing, syncNow }), [isSyncing, syncNow])
  return <SyncContext value={value}>{children}</SyncContext>
}
