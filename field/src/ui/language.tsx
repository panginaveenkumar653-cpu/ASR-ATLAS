import { getItem, setItemAsync } from 'expo-secure-store'
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { chooseStrings, needingReview, t, type Language } from '../strings'
import { Body, Button } from './kit'

const NAME = 'language'
function saved(): Language { try { return getItem(NAME) === 'te' ? 'te' : 'en' } catch { return 'en' } }

const LanguageContext = createContext<{ language: Language; /** How often it was switched since the app opened. */ switches: number; switchLanguage: () => void }>({ language: 'en', switches: 0, switchLanguage: () => {} })
export const useLanguage = () => use(LanguageContext)

/** Both languages are inside the app, so switching needs no signal. The choice belongs to the phone and is kept after logout. */
export default function LanguageProvider({ children }: { children: ReactNode }) {
  const [{ language, switches }, setState] = useState(() => ({ language: saved(), switches: 0 }))
  chooseStrings(language) // before anything below is drawn
  const switchLanguage = useCallback(() => setState((now) => {
    const next: Language = now.language === 'te' ? 'en' : 'te'
    void setItemAsync(NAME, next).catch(() => {}) // if it cannot be kept, it still counts until the app closes
    return { language: next, switches: now.switches + 1 }
  }), [])
  return <LanguageContext value={useMemo(() => ({ language, switches, switchLanguage }), [language, switches, switchLanguage])}>{children}</LanguageContext>
}

export function LanguageSwitch() {
  const { language, switchLanguage } = useLanguage()
  return (
    <View style={{ gap: 6 }}>
      <Button plain title={t.language.other} onPress={switchLanguage} />
      {language === 'te' && needingReview().length > 0 && <Body>{t.language.needsReview}</Body>}
    </View>
  )
}
