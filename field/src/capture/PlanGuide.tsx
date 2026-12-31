import { Pressable, StyleSheet, Text, View } from 'react-native'
import { valueText } from '../lib/format'
import type { Work } from '../round/model'
import { t } from '../strings'
import { Body, Heading, Notice } from '../ui/kit'
import { colors, TOUCH } from '../ui/theme'

export type SideState = 'done' | 'left' | 'returned'
export interface Side { id: string; name: string | null; side: Work['viewpoints'][number]['side']; state: SideState; /** Its number in the list. */ row: number }
/** Each state has its own sign and word. The colour only repeats them. */
export const SIGNS: Record<SideState, string> = { done: '✓', left: '○', returned: '!' }
export const stateText = (state: SideState) => (state === 'done' ? t.photos.isDone : state === 'returned' ? t.photos.isReturned : t.photos.isLeft)

type Plan = NonNullable<Work['plan']>
type Place = NonNullable<Side['side']>
const PLACES: Record<Plan, readonly Place[]> = {
  building: ['back', 'left', 'right', 'front'],
  road: ['start', 'along', 'end'],
  bridge: ['approachStart', 'under', 'approachEnd', 'side'],
  tank: ['side', 'pipe', 'front'],
}

/** A simple plan, not to scale. The server says what it is and where each photo belongs; nothing is guessed from a name. */
export default function PlanGuide({ plan, sides, onCamera }: { plan: Work['plan']; sides: readonly Side[]; onCamera: (viewpointId: string) => void }) {
  if (sides.length === 0) return null
  if (!plan) return <Body>{t.photos.noPlan}</Body>
  const at = (place: Place) => sides.filter(({ side }) => side === place)
  const isPlaced = ({ side }: Side) => side !== null && PLACES[plan].includes(side)
  const missing = sides.filter((side) => !isPlaced(side))
  const marks = (place: Place) => at(place).map((side) => <Mark key={side.id} {...side} onPress={() => onCamera(side.id)} />)
  return (
    <View style={styles.guide}>
      <Heading>{t.photos.plan[plan]}</Heading>
      {missing.length < sides.length && <Body>{plan === 'building' ? `${t.photos.planHelp} ${t.photos.frontIsBelow}` : t.photos.planHelp}</Body>}
      {plan === 'building' || plan === 'tank' ? (
        <View style={styles.around}>
          <View style={styles.row}>{plan === 'building' && marks('back')}</View>
          <View style={styles.middle}>
            <View style={styles.edge}>{marks(plan === 'building' ? 'left' : 'side')}</View>
            <View style={plan === 'building' ? styles.building : styles.tank} />
            <View style={styles.edge}>{marks(plan === 'building' ? 'right' : 'pipe')}</View>
          </View>
          <View style={styles.row}>{marks('front')}</View>
        </View>
      ) : plan === 'road' ? (
        <View style={styles.around}>
          <View style={styles.behind}><View style={styles.road} /></View>
          {/* The stops of the road, in the order that the server gives. */}
          <View style={styles.stops}>{[...at('start'), ...at('along'), ...at('end')].map((side) => <Mark key={side.id} {...side} onPress={() => onCamera(side.id)} />)}</View>
        </View>
      ) : (
        <View style={styles.around}>
          <View style={styles.behind}><View style={styles.water} /></View>
          <View style={styles.deck} />
          <View style={styles.middle}><View style={styles.edge}>{marks('approachStart')}</View><View style={styles.edge}>{marks('approachEnd')}</View></View>
          <View style={styles.middle}><View style={styles.edge} /><View style={styles.edge}>{marks('under')}</View><View style={styles.edge}>{marks('side')}</View></View>
        </View>
      )}
      {missing.length > 0 && <Notice>{t.photos.notOnPlan(missing.map(({ row }) => String(row)).join(', '))}</Notice>}
    </View>
  )
}

function Mark({ row, name, state, onPress }: Side & { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t.photos.onPlan(row, valueText(name), stateText(state))} onPress={onPress} style={({ pressed }) => [styles.mark, styles[state], pressed && styles.pressed]}>
      <Text style={[styles.markText, state === 'done' && styles.doneText, state === 'returned' && styles.returnedText]}>{`${row} ${SIGNS[state]}`}</Text>
    </Pressable>
  )
}
const styles = StyleSheet.create({
  guide: { gap: 8 },
  around: { gap: 6, padding: 8, borderWidth: 2, borderColor: colors.line, borderRadius: 8, backgroundColor: colors.ground, overflow: 'hidden' },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  middle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', gap: 6 },
  edge: { minWidth: TOUCH, gap: 6, alignItems: 'center' },
  building: { flex: 1, minHeight: 120, borderWidth: 4, borderColor: colors.muted, backgroundColor: colors.white },
  tank: { flex: 1, maxWidth: 120, height: 120, borderRadius: 60, borderWidth: 4, borderColor: colors.muted, backgroundColor: colors.white },
  behind: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center' },
  road: { flex: 1, width: 28, backgroundColor: colors.muted },
  stops: { alignItems: 'center', gap: 14 },
  water: { flex: 1, width: 88, borderLeftWidth: 4, borderRightWidth: 4, borderStyle: 'dashed', borderColor: colors.muted },
  deck: { position: 'absolute', left: 0, right: 0, top: 22, height: 28, backgroundColor: colors.muted },
  mark: { minWidth: TOUCH + 8, minHeight: TOUCH, borderRadius: 8, borderWidth: 3, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  markText: { fontSize: 22, fontWeight: '700', color: colors.ink },
  done: { backgroundColor: colors.brand, borderColor: colors.white }, doneText: { color: colors.white },
  left: { backgroundColor: colors.white, borderColor: colors.ink, borderStyle: 'dashed' },
  returned: { backgroundColor: colors.haltedGround, borderColor: colors.halted }, returnedText: { color: colors.halted },
  pressed: { opacity: 0.7 },
})
