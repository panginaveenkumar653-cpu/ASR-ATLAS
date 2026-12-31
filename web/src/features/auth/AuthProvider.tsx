import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { setSignedOutHandler, signInRequest, signOutRequest, startNewSession } from '../../api/client'
import { ApiError } from '../../api/errors'
import { createQueryClient } from '../../api/queryClient'
import { getMe, type Me } from '../../api/session'

type State =
  | { status: 'checking' | 'signingOut' | 'signOutFailed' }
  | { status: 'error'; error: unknown }
  | { status: 'signedOut'; reason: 'notSignedIn' | 'expired' | 'chosen' }
  | { status: 'signedIn'; user: Me; queries: QueryClient }

interface Auth {
  state: State
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => void
  checkAgain: () => void
}
const AuthContext = createContext<Auth | null>(null)

export function useAuth(): Auth {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth needs AuthProvider')
  return auth
}

/** For screens behind sign-in, where a user always exists. */
export function useUser(): { user: Me; signOut: () => void } {
  const { state, signOut } = useAuth()
  if (state.status !== 'signedIn') throw new Error('useUser needs a signed-in user')
  return { user: state.user, signOut }
}

const isSame = (a: Me, b: Me) => JSON.stringify(a) === JSON.stringify(b)

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'checking' })
  const turn = useRef(0) // a late answer from an earlier step is ignored
  const otherTabs = useRef<BroadcastChannel | null>(null)

  const checkUser = useCallback(async ({ quiet }: { quiet: boolean }) => {
    const mine = ++turn.current
    if (!quiet) setState({ status: 'checking' })
    try {
      const user = await getMe()
      if (mine !== turn.current) return
      // The same user keeps the loaded data. Another user, role or area starts empty.
      setState((now) => (now.status === 'signedIn' && isSame(now.user, user) ? now : { status: 'signedIn', user, queries: createQueryClient() }))
    } catch (error) {
      if (mine !== turn.current) return
      if (error instanceof ApiError && error.kind === 'signedOut') setState((now) => (now.status === 'signedOut' ? now : { status: 'signedOut', reason: quiet ? 'expired' : 'notSignedIn' }))
      else if (!quiet) setState({ status: 'error', error })
    }
  }, [])

  useEffect(() => {
    setSignedOutHandler(() => {
      setState((now) => (now.status === 'signedIn' ? { status: 'signedOut', reason: 'expired' } : now))
    })
    void checkUser({ quiet: false })
    return () => setSignedOutHandler(() => {})
  }, [checkUser])

  // Someone may sign in or out in another tab. All tabs share one cookie, so each must check who it is.
  useEffect(() => {
    const channel = new BroadcastChannel('asr-atlas-session')
    otherTabs.current = channel
    channel.onmessage = () => { startNewSession(); void checkUser({ quiet: false }) }
    return () => channel.close()
  }, [checkUser])

  // Coming back to this tab: check that the session is still good and still the same user.
  const isSignedIn = state.status === 'signedIn'
  useEffect(() => {
    if (!isSignedIn) return undefined
    const onVisible = () => { if (document.visibilityState === 'visible') void checkUser({ quiet: true }) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [isSignedIn, checkUser])

  // Empty the earlier user's data as soon as it is no longer in use.
  const queries = state.status === 'signedIn' ? state.queries : null
  useEffect(() => () => queries?.clear(), [queries])

  const signIn = useCallback(async (username: string, password: string) => {
    await signInRequest(username, password)
    startNewSession()
    turn.current += 1
    const user = await getMe()
    setState({ status: 'signedIn', user, queries: createQueryClient() })
    otherTabs.current?.postMessage('changed')
  }, [])

  const signOut = useCallback(async () => {
    turn.current += 1
    setState({ status: 'signingOut' }) // removes everything from the screen at once
    try {
      await signOutRequest()
      startNewSession()
      setState({ status: 'signedOut', reason: 'chosen' })
      otherTabs.current?.postMessage('changed')
    } catch {
      setState({ status: 'signOutFailed' })
    }
  }, [])

  const auth = useMemo<Auth>(() => ({
    state, signIn, signOut: () => void signOut(), checkAgain: () => void checkUser({ quiet: false }),
  }), [state, signIn, signOut, checkUser])
  return (
    <AuthContext.Provider value={auth}>
      {queries ? <QueryClientProvider client={queries}>{children}</QueryClientProvider> : children}
    </AuthContext.Provider>
  )
}
