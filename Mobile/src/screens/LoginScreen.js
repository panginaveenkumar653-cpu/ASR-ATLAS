import { useState } from 'react'
import { describeError } from '../logic/api.js'
import { Body, Button, Field, Notice, Title } from '../ui.js'

export default function LoginScreen({ onSignIn, onCancel }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  async function submit() {
    setBusy(true)
    setProblem('')
    try {
      await onSignIn(username.trim(), password)
    } catch (error) {
      if (error.kind === 'signed-out') setProblem('The username or password is not correct.')
      else setProblem(error.kind ? describeError(error) : error.message)
      setPassword('')
      setBusy(false)
    }
  }

  return (
    <>
      <Title>Sign in</Title>
      <Body>You need a connection to sign in. After that, the app works without one.</Body>
      <Field label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="username" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
      {problem ? <Notice problem>{problem}</Notice> : null}
      <Button title={busy ? 'Signing in…' : 'Sign in'} disabled={busy || !username.trim() || !password} onPress={submit} />
      {onCancel ? <Button plain title="Not now" onPress={onCancel} /> : null}
    </>
  )
}
