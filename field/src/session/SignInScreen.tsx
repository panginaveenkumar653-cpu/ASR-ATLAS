import { useState } from 'react'
import { TextInput, View } from 'react-native'
import { describeError, isKind } from '../api/errors'
import { t } from '../strings'
import { Body, Button, Notice, Screen, styles, Title } from '../ui/kit'
import { LanguageSwitch } from '../ui/language'
import { OtherUserError, useSessionState } from './SessionProvider'

/** Also used to sign in again. The engineer then keeps everything on the phone. */
export default function SignInScreen({ again, onDone, onBack }: { again?: string; onDone?: () => void; onBack?: () => void }) {
  const { signIn } = useSessionState()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [isShown, setIsShown] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function submit() {
    if (isBusy || !username.trim() || !password) return
    setIsBusy(true)
    setProblem(null)
    try {
      await signIn(username.trim(), password)
      onDone?.()
    } catch (error) {
      setPassword('')
      setIsBusy(false)
      setProblem(error instanceof OtherUserError ? t.signIn.otherUser(again ?? '') : isKind(error, 'signedOut') || isKind(error, 'invalid') ? t.signIn.wrong : describeError(error))
    }
  }
  return (
    <Screen action={<Button title={isBusy ? t.signIn.busy : t.signIn.button} disabled={isBusy || !username.trim() || !password} onPress={() => void submit()} />}>
      <Title>{again === undefined ? t.signIn.title : t.signIn.againTitle}</Title>
      <Body>{again === undefined ? t.signIn.needsSignal : t.signIn.againText(again)}</Body>
      <View>
        <Body strong>{t.signIn.username}</Body>
        <TextInput accessibilityLabel={t.signIn.username} style={styles.input} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="username" />
      </View>
      <View>
        <Body strong>{t.signIn.password}</Body>
        <TextInput accessibilityLabel={t.signIn.password} style={styles.input} value={password} onChangeText={setPassword} secureTextEntry={!isShown} autoCapitalize="none" autoCorrect={false} autoComplete="password" onSubmitEditing={() => void submit()} />
      </View>
      <Button plain title={isShown ? t.signIn.hide : t.signIn.show} onPress={() => setIsShown(!isShown)} />
      {problem && <Notice isProblem>{problem}</Notice>}
      {again === undefined && <LanguageSwitch />}
      {onBack && <Button plain title={t.back} onPress={onBack} />}
    </Screen>
  )
}
