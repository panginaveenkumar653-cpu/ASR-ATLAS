import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ApiError } from '../../api/errors'
import { ErrorState, Skeleton } from '../../components/States'
import { useAuth, useUser } from './AuthProvider'
import { mayOpen, type Screen } from './roles'
import SignInFrame from './SignInFrame'

/** Shows its content only to a signed-in user. Others go to /login and come back here afterwards. */
export default function RequireAuth({ children }: { children: ReactNode }) {
  const { state, checkAgain, signOut } = useAuth()
  const { pathname, search, hash } = useLocation()
  switch (state.status) {
    case 'signedIn':
      return children
    case 'checking':
      return <SignInFrame><Skeleton label="Checking sign-in" /></SignInFrame>
    case 'signingOut':
      return <SignInFrame><Skeleton label="Signing out" /></SignInFrame>
    case 'error':
      return <SignInFrame><ErrorState error={state.error} onRetry={checkAgain} /></SignInFrame>
    case 'signOutFailed':
      return (
        <SignInFrame>
          <div role="alert" className="rounded border border-halted p-4">
            <h1>You may still be signed in</h1>
            <p>The server did not confirm the sign-out. Do not leave this computer until it does.</p>
            <button type="button" className="btn-primary mt-3" onClick={signOut}>Sign out again</button>
          </div>
        </SignInFrame>
      )
    case 'signedOut':
      // After a chosen sign-out the next person starts fresh, not on the last person's page.
      return <Navigate to="/login" replace state={state.reason === 'chosen' ? null : { from: pathname + search + hash }} />
  }
}

export function RequireRole({ screen, children }: { screen: Screen; children: ReactNode }) {
  const { user } = useUser()
  return mayOpen(user.role, screen) ? children : <ErrorState error={new ApiError('forbidden', 403)} />
}
