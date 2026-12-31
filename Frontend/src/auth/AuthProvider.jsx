import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { isSession } from '../api/checks.js'
import { createSession, deleteSession, getSession, setSignedOutHandler } from '../api/client.js'
import { ErrorState, Loading } from '../components/States.jsx'
import LoginPage from './LoginPage.jsx'

const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

// The server keeps the session in an HttpOnly cookie. This code cannot read it,
// and stores nothing about the user in the browser.
export default function AuthProvider({ children }) {
  const navigate = useNavigate()
  const [state, setState] = useState({ status: 'checking' })
  const turn = useRef(0) // a late reply from an earlier step is ignored

  const checkSession = useCallback(async ({ quiet }) => {
    const mine = ++turn.current
    if (!quiet) setState({ status: 'checking' })
    try {
      const user = await getSession(isSession)
      if (mine !== turn.current) return
      setState((now) => (JSON.stringify(now.user) === JSON.stringify(user) ? now : { status: 'signed-in', user }))
    } catch (error) {
      if (mine !== turn.current) return
      if (error.kind === 'signed-out') setState({ status: 'signed-out', expired: Boolean(quiet) })
      else if (!quiet) setState({ status: 'error', error })
    }
  }, [])

  useEffect(() => { checkSession({ quiet: false }) }, [checkSession])

  useEffect(() => {
    setSignedOutHandler(() => {
      turn.current += 1
      setState((now) => (now.status === 'signed-in' ? { status: 'signed-out', expired: true } : now))
    })
    return () => setSignedOutHandler(() => {})
  }, [])

  // Another person may have signed in from a second tab. Check on return to this one.
  const signedIn = state.status === 'signed-in'
  useEffect(() => {
    if (!signedIn) return undefined
    const onVisible = () => { if (document.visibilityState === 'visible') checkSession({ quiet: true }) }
    const onPageShow = (event) => { if (event.persisted) checkSession({ quiet: false }) }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [signedIn, checkSession])

  async function signIn(username, password) {
    const user = await createSession({ username, password }, isSession)
    turn.current += 1
    setState({ status: 'signed-in', user })
  }

  async function signOut() {
    turn.current += 1
    setState({ status: 'signing-out' }) // clears the screen at once
    navigate('/', { replace: true })
    try {
      await deleteSession()
      setState({ status: 'signed-out' })
    } catch (error) {
      setState({ status: error.kind === 'signed-out' ? 'signed-out' : 'sign-out-failed' })
    }
  }

  if (state.status === 'signed-in') {
    // A different user, role or area gives a new key, so React rebuilds every
    // screen and nothing loaded for the previous user can remain.
    return (
      <AuthContext.Provider key={JSON.stringify(state.user)} value={{ user: state.user, signOut }}>
        {children}
      </AuthContext.Provider>
    )
  }
  return (
    <main className="sign-in">
      <p className="site-name"><strong>ASR ATLAS</strong> <span>ITDA Paderu</span></p>
      {state.status === 'checking' && <Loading label="Checking sign-in" />}
      {state.status === 'signing-out' && <Loading label="Signing out" />}
      {state.status === 'error' && <ErrorState error={state.error} onRetry={() => checkSession({ quiet: false })} />}
      {state.status === 'signed-out' && <LoginPage expired={state.expired} onSignIn={signIn} />}
      {state.status === 'sign-out-failed' && (
        <div className="state state-error" role="alert">
          <h1>You may still be signed in</h1>
          <p>The server did not confirm the sign-out. Do not leave this device until it does.</p>
          <button type="button" onClick={signOut}>Sign out again</button>
        </div>
      )}
    </main>
  )
}
