import type { ReactNode } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '../strings'
import { colors, TOUCH } from './theme'

/** The main action stays at the bottom, where a thumb reaches it. */
export function Screen({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      {action && <Footer>{action}</Footer>}
    </KeyboardAvoidingView>
  )
}
export function Footer({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets()
  return <View style={[styles.footer, { paddingBottom: 12 + bottom }]}>{children}</View>
}
export function Button({ title, onPress, disabled = false, plain = false }: { title: string; onPress: () => void; disabled?: boolean; plain?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, plain && styles.plain, disabled && styles.disabled, pressed && styles.pressed]}>
      <Text style={[styles.buttonText, plain && styles.plainText, disabled && styles.disabledText]}>{title}</Text>
    </Pressable>
  )
}
export const Title = ({ children }: { children: string }) => <Text accessibilityRole="header" style={styles.title}>{children}</Text>
export const Heading = ({ children }: { children: string }) => <Text accessibilityRole="header" style={styles.heading}>{children}</Text>
export const Body = ({ children, strong = false }: { children: ReactNode; strong?: boolean }) => <Text style={[styles.body, strong && styles.strong]}>{children}</Text>
export const Notice = ({ children, isProblem = false }: { children: string; isProblem?: boolean }) => <Text accessibilityRole={isProblem ? 'alert' : undefined} style={[styles.notice, isProblem && styles.problem]}>{children}</Text>
/** Words in a box. The colour only repeats what the words say. */
export const Tag = ({ children, isProblem = false }: { children: string; isProblem?: boolean }) => <Text style={[styles.tag, isProblem && styles.problemTag]}>{children}</Text>
export const Fact = ({ label, value }: { label: string; value: string }) => <Text style={styles.body}><Text style={styles.label}>{label}: </Text>{value}</Text>
export const Loading = () => <View style={styles.middle}><ActivityIndicator size="large" color={colors.brand} accessibilityLabel={t.loading} /></View>

export const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.white },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16, gap: 14 },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.white, gap: 8 },
  button: { minHeight: TOUCH, minWidth: TOUCH, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 8, borderWidth: 2, borderColor: colors.brand, backgroundColor: colors.brand, justifyContent: 'center' },
  plain: { backgroundColor: colors.white },
  pressed: { opacity: 0.7 },
  disabled: { backgroundColor: colors.ground, borderColor: colors.line },
  buttonText: { color: colors.white, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  plainText: { color: colors.brand },
  disabledText: { color: colors.muted },
  title: { fontSize: 28, fontWeight: '700', color: colors.ink },
  heading: { flexShrink: 1, fontSize: 22, fontWeight: '700', color: colors.ink },
  body: { fontSize: 18, lineHeight: 26, color: colors.ink },
  strong: { fontWeight: '700' },
  label: { color: colors.muted },
  input: { minHeight: TOUCH, borderWidth: 2, borderColor: colors.muted, borderRadius: 8, paddingHorizontal: 12, fontSize: 20, color: colors.ink, backgroundColor: colors.white },
  notice: { fontSize: 18, lineHeight: 26, color: colors.ink, backgroundColor: colors.ground, borderRadius: 8, padding: 12 },
  problem: { color: colors.halted, backgroundColor: colors.haltedGround, borderWidth: 2, borderColor: colors.halted },
  tag: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: colors.warn, backgroundColor: colors.warnGround, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  problemTag: { color: colors.halted, backgroundColor: colors.haltedGround },
})
