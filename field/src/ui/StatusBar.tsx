import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { isTestBuild } from '../lib/env'
import { t } from '../strings'
import { useIsOnline } from './network'
import { colors } from './theme'

/** Always at the top of every screen. */
export default function StatusBar({ waiting }: { waiting: number | null }) {
  const { top } = useSafeAreaInsets()
  const isOnline = useIsOnline()
  return (
    <View accessibilityLiveRegion="polite" style={[styles.bar, isOnline ? styles.online : styles.offline, { paddingTop: top + 6 }]}>
      <Text style={styles.text}>{isOnline ? `● ${t.bar.online}` : `○ ${t.bar.noSignal}`}{isTestBuild ? ` · ${t.testBuild}` : ''}</Text>
      {waiting !== null && <Text style={styles.text}>{t.bar.waiting(waiting)}</Text>}
    </View>
  )
}
const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, paddingHorizontal: 16, paddingBottom: 6 },
  online: { backgroundColor: colors.brand },
  offline: { backgroundColor: colors.ink },
  text: { color: colors.white, fontSize: 18, fontWeight: '700' },
})
