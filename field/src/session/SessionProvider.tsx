import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createClient, getAs, login, logout, type Client } from '../api/client'
import { apiUrl } from '../lib/env'
import { openStore } from '../storage/database'
import { createKeeper, forgetSession, loadTokens, loadUser, saveUser, userSchema, type User } from '../storage/secrets'
import type { Store } from '../storage/store'

export interface Session { user: User; store: Store; client: Client; /** The server ended the sign-in. Work goes on, sending waits. */ hasExpired: boolean }
type State = { status: 'starting' } | { status: 'failed'; error: unknown } | { status: 'signedOut' } | { status: 'ready'; session: Session }
interface Actions { start: () => Promise<void>; signIn: (username: string, password: string) => Promise<void>; logOut: () => Promise<void> }

/** Another person signed in while this phone is open for someone. */
export class OtherUserError extends Error {}

const SessionContext = createContext<(Actions & { state: State }) | null>(null)
export function useSessionState() {
  const value = use(SessionContext)
  if (!value) throw new Error('SessionProvider is missing')
  return value
}
export function useSession(): Session {
  const { state } = useSessionState()
  if (state.status !== 'ready') throw new Error('Nobody is signed in')
  return state.session
}

export default function SessionProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const [state, setState] = useState<State>({ status: 'starting' })
  const current = useRef<{ session: Session; keeper: ReturnType<typeof createKeeper> } | null>(null)

  const show = useCallback((session: Session, keeper: ReturnType<typeof createKeeper>) => {
    current.current = { session, keeper }
    setState({ status: 'ready', session })
  }, [])
  const newKeeper = useCallback((tokens: Parameters<typeof createKeeper>[0]) => {
    const keeper = createKeeper(tokens, () => {
      const now = current.current
      if (now?.keeper === keeper) show({ ...now.session, hasExpired: true }, keeper)
    })
    return keeper
  }, [show])

  // Needs no signal: the user, the key and the works are all on the phone.
  const start = useCallback(async () => {
    setState({ status: 'starting' })
    try {
      const user = await loadUser()
      if (!user || !apiUrl) { setState({ status: 'signedOut' }); return }
      const [tokens, store] = [await loadTokens(), await openStore(user.id)]
      const keeper = newKeeper(tokens)
      show({ user, store, client: createClient(apiUrl, keeper), hasExpired: tokens === null }, keeper)
    } catch (error) {
      setState({ status: 'failed', error }) // nothing is deleted
    }
  }, [newKeeper, show])
  useEffect(() => { void start() }, [start])

  const signIn = useCallback(async (username: string, password: string) => {
    if (!apiUrl) return
    const tokens = await login(apiUrl, username, password)
    const before = current.current
    let user: User
    try {
      user = await getAs(apiUrl, '/me', tokens, userSchema)
      if (before && before.session.user.id !== user.id) throw new OtherUserError()
    } catch (error) {
      void logout(apiUrl, tokens) // these tokens will not be used
      throw error
    }
    const store = before?.session.store ?? await openStore(user.id)
    await before?.keeper.close()
    const keeper = newKeeper(tokens)
    await saveUser(user)
    await keeper.save(tokens)
    show({ user, store, client: createClient(apiUrl, keeper), hasExpired: false }, keeper)
  }, [newKeeper, show])

  /** Forgets the person, not their work. The encrypted file and its key stay for when they come back. */
  const logOut = useCallback(async () => {
    const now = current.current
    if (!now) return
    const tokens = now.keeper.get()
    await now.keeper.close()
    await forgetSession()
    current.current = null
    setState({ status: 'signedOut' })
    cache.clear()
    await now.session.store.close().catch(() => {})
    if (tokens && apiUrl) void logout(apiUrl, tokens)
  }, [cache])

  const value = useMemo(() => ({ state, start, signIn, logOut }), [state, start, signIn, logOut])
  return <SessionContext value={value}>{children}</SessionContext>
}
