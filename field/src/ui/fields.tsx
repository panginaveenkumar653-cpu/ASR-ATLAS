import { Pressable, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native'
import { Body, styles as kit } from './kit'
import { colors, TOUCH } from './theme'

/** `note` stands under the label, such as last week's value. It is never put into the box. */
export function Field({ label, value, onChange, note, problem, isLong = false, keyboard = 'default' }: { label: string; value: string; onChange: (value: string) => void; note?: string | undefined; problem?: string | false | undefined; isLong?: boolean; keyboard?: KeyboardTypeOptions }) {
  return (
    <View style={styles.field}>
      <Body strong>{label}</Body>
      {note && <Text style={styles.note}>{note}</Text>}
      <TextInput accessibilityLabel={label} accessibilityHint={note} style={kit.input} value={value} onChangeText={onChange} multiline={isLong} maxLength={isLong ? 1000 : 100} keyboardType={keyboard} />
      {problem && <Text accessibilityRole="alert" style={styles.problem}>{problem}</Text>}
    </View>
  )
}
export function Choice<T extends string>({ label, options, value, onChange, note }: { label: string; options: readonly { value: T; text: string }[]; value: T | null; onChange: (value: T) => void; note?: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.field}>
      <Body strong>{label}</Body>
      {note && <Text style={styles.note}>{note}</Text>}
      {options.map((option) => {
        const checked = option.value === value
        return (
          <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.text} accessibilityState={{ checked }} onPress={() => onChange(option.value)} style={[styles.option, checked && styles.chosen]}>
            <Text style={kit.body}>{`${checked ? '◉' : '○'}  ${option.text}`}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
export function Tick({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={[styles.option, value && styles.chosen]}>
      <Text style={kit.body}>{`${value ? '☑' : '☐'}  ${label}`}</Text>
    </Pressable>
  )
}
const styles = StyleSheet.create({
  field: { gap: 6 },
  note: { fontSize: 17, color: colors.muted },
  problem: { fontSize: 18, fontWeight: '700', color: colors.halted },
  option: { minHeight: TOUCH, justifyContent: 'center', borderWidth: 2, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.white },
  chosen: { borderColor: colors.brand, backgroundColor: colors.ground },
})
