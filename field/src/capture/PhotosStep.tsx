import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { timeText, valueText } from '../lib/format'
import type { Work } from '../round/model'
import type { TakenPhoto } from '../storage/store'
import { t } from '../strings'
import { Body, Button, Heading, Notice, Screen, Tag } from '../ui/kit'
import { colors } from '../ui/theme'
import PlanGuide, { SIGNS, stateText, type SideState } from './PlanGuide'

interface Props { top: ReactNode; work: Work; /** Those of this report. */ photos: readonly TakenPhoto[]; /** The return that this report corrects. */ correcting: Work['returned']; onCamera: (viewpointId: string) => void; onPhoto: (photoId: string) => void; onNext: () => void; onBack: () => void }

/** The viewpoint is chosen here, before the camera opens. */
export default function PhotosStep({ top, work, photos, correcting, onCamera, onPhoto, onNext, onBack }: Props) {
  const rows = work.viewpoints.map((viewpoint, index) => {
    const taken = photos.filter((photo) => photo.viewpointId === viewpoint.id)
    const state: SideState = taken.length > 0 ? 'done' : correcting?.viewpointIds?.includes(viewpoint.id) ? 'returned' : 'left'
    return { ...viewpoint, row: index + 1, taken, state }
  })
  const left = rows.find(({ state }) => state === 'returned') ?? rows.find(({ state }) => state === 'left')
  const goOn = (isPlain: boolean) => <Button plain={isPlain} title={t.photos.goOn} onPress={onNext} />
  return (
    <Screen action={left ? <Button title={t.photos.next(valueText(left.name))} onPress={() => onCamera(left.id)} /> : goOn(false)}>
      {top}
      {rows.length > 0 ? <Body strong>{t.photos.done(rows.filter(({ taken }) => taken.length > 0).length, rows.length)}</Body> : <Notice isProblem>{t.photos.noViewpoints}</Notice>}
      {correcting && correcting.viewpointIds === null && <Notice>{t.photos.returnedUnknown}</Notice>}
      <PlanGuide plan={work.plan} sides={rows} onCamera={onCamera} />
      <Notice>{t.photos.safety}</Notice>
      {rows.map(({ id, name, taken, state, row }) => {
        const newest = taken.at(-1)
        return (
          <View key={id} style={styles.row}>
            <View style={styles.top}><Heading>{`${row}. ${valueText(name)}`}</Heading><Tag isProblem={state === 'returned'}>{`${SIGNS[state]} ${stateText(state)}`}</Tag></View>
            {newest && <Body>{t.photos.takenAt(timeText(newest.takenAt), taken.length)}</Body>}
            {newest?.needsReview && <Body>{t.photos.forReview}</Body>}
            {newest && <Button plain title={t.photos.see(valueText(name))} onPress={() => onPhoto(newest.clientPhotoUuid)} />}
            <Button plain title={newest ? t.photos.another(valueText(name)) : t.photos.take(valueText(name))} onPress={() => onCamera(id)} />
          </View>
        )
      })}
      {left && goOn(true)}
      <Button plain title={t.back} onPress={onBack} />
    </Screen>
  )
}
const styles = StyleSheet.create({
  row: { gap: 8, borderWidth: 2, borderColor: colors.line, borderRadius: 8, padding: 12 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
})
