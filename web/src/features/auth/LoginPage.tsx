import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { z } from 'zod'
import { ApiError, describeError } from '../../api/errors'
import { ErrorState, Skeleton } from '../../components/States'
import { useAuth } from './AuthProvider'
import SignInFrame from './SignInFrame'

// Only a page of this app, never another website.
const fromSchema = z.object({ from: z.string().regex(/^\/(?!\/)/) })

export default function LoginPage() {
  const { state, checkAgain } = useAuth()
  const from = fromSchema.safeParse(useLocation().state)
  if (state.status === 'signedIn') return <Navigate to={from.success ? from.data.from : '/'} replace />
  return (
    <SignInFrame>
      <title>Sign in · ASR ATLAS</title>
      {state.status === 'checking' && <Skeleton label="Checking sign-in" />}
      {state.status === 'error' && <ErrorState error={state.error} onRetry={checkAgain} />}
      {state.status === 'signedOut' && <LoginForm hasExpired={state.reason === 'expired'} />}
    </SignInFrame>
  )
}

function LoginForm({ hasExpired }: { hasExpired: boolean }) {
  const { signIn } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setIsBusy(true)
    setProblem(null)
    try {
      await signIn(username.trim(), password)
    } catch (error) {
      const { title, message } = describeError(error)
      setProblem(error instanceof ApiError && error.kind === 'signedOut' ? 'The username or password is not correct.' : `${title}. ${message}`)
      setPassword('')
      setIsBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <h1>Sign in</h1>
      {hasExpired && <p role="status" className="rounded border border-suspected p-3">Your session has ended. Sign in to go back to your page.</p>}
      <label className="grid gap-1 font-medium">
        Username
        <input className="field" required autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(event) => setUsername(event.target.value)} />
      </label>
      <label className="grid gap-1 font-medium">
        Password
        <input className="field" required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      {problem && <p role="alert" className="font-medium text-halted">{problem}</p>}
      <button type="submit" className="btn-primary" disabled={isBusy}>{isBusy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  )
}
