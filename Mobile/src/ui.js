import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

export const colors = { ink: '#17261f', muted: '#4c5d54', line: '#c9d3cc', ground: '#f3f6f3', forest: '#14532d', red: '#8c1d18', amber: '#6b3a00', amberGround: '#fff1d6' }

export function Button({ title, onPress, disabled, plain }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, plain && styles.plain, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <Text style={[styles.buttonText, plain && styles.plainText, disabled && styles.disabledText]}>{title}</Text>
    </Pressable>
  )
}

export function Field({ label, mistake, ...input }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} style={[styles.input, input.multiline && styles.tall, mistake && styles.wrong]} {...input} />
      {mistake ? <Text style={styles.mistake} accessibilityRole="alert">{mistake}</Text> : null}
    </View>
  )
}

export function Check({ label, checked, onChange }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => onChange(!checked)} style={styles.check}>
      <Text style={styles.box}>{checked ? '☑' : '☐'}</Text>
      <Text style={styles.body}>{label}</Text>
    </Pressable>
  )
}

export function Notice({ children, problem }) {
  return <Text accessibilityRole={problem ? 'alert' : undefined} style={[styles.notice, problem && styles.problem]}>{children}</Text>
}

export const Title = ({ children }) => <Text accessibilityRole="header" style={styles.title}>{children}</Text>
export const Heading = ({ children }) => <Text accessibilityRole="header" style={styles.heading}>{children}</Text>
export const Body = ({ children }) => <Text style={styles.body}>{children}</Text>
export const Card = ({ children }) => <View style={styles.card}>{children}</View>

const missing = (value) => value === null || value === undefined || String(value).trim() === ''
export const valueText = (value) => (missing(value) ? 'Not recorded' : String(value))
export function workTitle(work) {
  if (!missing(work.name)) return work.name
  if (work.recordKind !== 'road') return 'Not recorded'
  return `Road name not recorded (${valueText(work.type)}, ${valueText(work.villages?.join(', '))}, ID ${work.stableId})`
}
export function dayText(day) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '')
  return match ? `${match[3]}-${match[2]}-${match[1]}` : 'Not recorded'
}
export function timeText(iso) {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return 'Not recorded'
  const two = (number) => String(number).padStart(2, '0')
  return `${two(date.getDate())}-${two(date.getMonth() + 1)}-${date.getFullYear()} ${two(date.getHours())}:${two(date.getMinutes())}`
}

const styles = StyleSheet.create({
  button: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, marginVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: colors.forest, backgroundColor: colors.forest, justifyContent: 'center' },
  plain: { backgroundColor: '#fff' },
  pressed: { opacity: 0.75 },
  disabled: { backgroundColor: '#e1e6e2', borderColor: '#9aa69f' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600', textAlign: 'center' },
  plainText: { color: colors.forest },
  disabledText: { color: '#56625b' },
  field: { marginVertical: 8 },
  label: { fontSize: 16, fontWeight: '600', color: colors.ink, marginBottom: 4 },
  input: { minHeight: 50, borderWidth: 1, borderColor: '#66766d', borderRadius: 6, paddingHorizontal: 12, fontSize: 17, color: colors.ink, backgroundColor: '#fff' },
  tall: { minHeight: 88, textAlignVertical: 'top', paddingTop: 10 },
  wrong: { borderColor: colors.red, borderWidth: 2 },
  mistake: { color: colors.red, fontSize: 16, marginTop: 4 },
  check: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: 10 },
  box: { fontSize: 28, color: colors.forest },
  notice: { fontSize: 16, lineHeight: 23, color: colors.ink, backgroundColor: '#e3f3e8', borderColor: colors.forest, borderWidth: 1, borderRadius: 6, padding: 12, marginVertical: 6 },
  problem: { color: colors.amber, backgroundColor: colors.amberGround, borderColor: colors.amber },
  title: { fontSize: 26, fontWeight: '700', color: colors.ink, marginVertical: 8 },
  heading: { fontSize: 19, fontWeight: '700', color: colors.ink, marginTop: 16, marginBottom: 4 },
  body: { fontSize: 16, lineHeight: 23, color: colors.ink, flexShrink: 1 },
  card: { backgroundColor: '#fff', borderColor: colors.line, borderWidth: 1, borderRadius: 6, padding: 14, marginVertical: 6 },
})
