import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { io } from 'socket.io-client'
import { env } from '../../lib/env'

export const ACCEPTED_EVENT = 'report:accepted'
const POLL_MS = 60_000
const JOIN_MS = 500 // several events close together cause one refetch

const LiveContext = createContext(false)
/** True while the live connection works. */
export const useIsLive = () => useContext(LiveContext)

/** Village, mandal and district figures are asked for again at the same moment, so they never show different times. */
function refetchFigures(cache: QueryClient) {
  const isMap = (key: readonly unknown[]) => key[0] === 'atlas' && key[1] === 'map'
  void cache.invalidateQueries({ predicate: ({ queryKey }) => ['dashboard', 'habitation', 'work', 'review', 'quality', 'atlas'].includes(String(queryKey[0])) && !isMap(queryKey) })
  void cache.invalidateQueries({ predicate: ({ queryKey }) => isMap(queryKey), refetchType: 'none' }) // large, so only when it is opened next
}

/**
 * One connection for each signed-in user. An event is only a signal: its content is not read, and every number comes
 * from the API, which checks the officer's area. The session cookie signs the connection in.
 */
export default function LiveProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const [isLive, setIsLive] = useState(false)

  useEffect(() => {
    const socket = io(new URL(env.apiUrl, window.location.href).origin, { path: '/socket.io', withCredentials: true })
    const startedAt = Date.now()
    let hasConnected = false
    let waiting: ReturnType<typeof setTimeout> | undefined
    const refetchSoon = () => { waiting ??= setTimeout(() => { waiting = undefined; refetchFigures(cache) }, JOIN_MS) }

    socket.on('connect', () => {
      setIsLive(true)
      // Something may have been accepted while there was no connection.
      if (hasConnected || Date.now() - startedAt > 2000) refetchSoon()
      hasConnected = true
    })
    socket.on('disconnect', () => setIsLive(false))
    socket.on(ACCEPTED_EVENT, refetchSoon)

    // Without a connection: every 60 seconds, and when the officer comes back to this window.
    const catchUp = () => {
      if (socket.connected || document.visibilityState === 'hidden') return
      refetchFigures(cache)
      // After a refusal, such as an expired session, the library does not try again by itself. The refetch renews the session first.
      if (!socket.active) setTimeout(() => { if (!socket.connected) socket.connect() }, 2000)
    }
    const timer = setInterval(catchUp, POLL_MS)
    window.addEventListener('focus', catchUp)
    return () => {
      clearInterval(timer)
      clearTimeout(waiting)
      window.removeEventListener('focus', catchUp)
      socket.disconnect()
    }
  }, [cache])

  return <LiveContext.Provider value={isLive}>{children}</LiveContext.Provider>
}
