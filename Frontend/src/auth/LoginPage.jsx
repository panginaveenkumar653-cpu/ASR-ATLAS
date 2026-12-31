import { useState } from 'react'
import { describeError } from '../api/errors.js'

// Shown in place of any page, so the address the user asked for opens after sign-in.
export default function LoginPage({ expired, onSignIn }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      await onSignIn(username.trim(), password)
    } catch (error) {
      const { title, message: detail } = describeError(error)
      setMessage(error.kind === 'signed-out' ? 'The username or password is not correct.' : `${title}. ${detail}`)
      setPassword('')
      setBusy(false)
    }
  }

  return (
    <form className="form card" onSubmit={submit}>
      <h1>Sign in</h1>
      {expired && <p className="notice notice-warning" role="status">Your session has ended. Sign in again.</p>}
      <label className="field">
        Username
        <input required autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(event) => setUsername(event.target.value)} />
      </label>
      <label className="field">
        Password
        <input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      {message && <p className="inline-error" role="alert">{message}</p>}
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  )
}
