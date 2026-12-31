import { useMemo } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { describeError } from '../api/errors'
import { useSession } from '../session/SessionProvider'
import { dayText, distanceText, indianDay, timeText, valueText } from '../lib/format'
import { t } from '../strings'
import { Body, Button, Fact, Footer, Loading, Notice, styles as kit, Tag, Title } from '../ui/kit'
import { colors, TOUCH } from '../ui/theme'
import { sortRound, workName, type RoundRow } from './model'
import { isWaiting } from '../storage/store'
import { useDrafts, useReports, useRound } from './queries'
import { useRoundUpdate } from './RoundUpdater'
import { useHere } from './useHere'
import { LanguageSwitch } from '../ui/language'
import { useNotes } from '../voice/useRecorder'

export default function RoundScreen({ onOpen, onReports, onLogOut, onSignIn }: { onOpen: (workId: string) => void; onReports: () => void; onLogOut: () => void; onSignIn: () => void }) {
  const { hasExpired } = useSession()
  const round = useRound()
  const reports = useReports()
  const drafts = useDrafts()
  const notes = useNotes()
  const { isUpdating, error, update } = useRoundUpdate()
  const { here, checkAgain } = useHere()
  const rows = useMemo(() => sortRound(round.data?.works ?? [], here.spot, indianDay(new Date())), [round.data, here.spot])
  const labels = useMemo(() => {
    const map = new Map<string, string[]>()
    const add = (workId: string, label: string) => { const list = map.get(workId) ?? []; if (!list.includes(label)) map.set(workId, [...list, label]) }
    for (const { workId, state } of reports.data?.filter(isWaiting) ?? []) add(workId, t.reports.states[state])
    for (const workId of drafts.data ?? []) add(workId, t.reports.draft)
    for (const { workId, state } of notes.data ?? []) if (state === 'ready') add(workId, t.voice.isReady)
    return map
  }, [reports.data, drafts.data, notes.data])
  if (round.isPending) return <Loading />
  const { savedAt = null, missingPhotos = 0 } = round.data ?? {}

  const header = (
    <View style={styles.header}>
      <View style={styles.top}>
        <Title>{t.round.title}</Title>
        <Button plain title={t.logout.button} onPress={onLogOut} />
      </View>
      <LanguageSwitch />
      <Button plain title={t.reports.open(reports.data?.filter(isWaiting).length ?? 0)} onPress={onReports} />
      <Body strong>{savedAt ? t.round.savedAt(timeText(savedAt)) : t.round.neverSaved}</Body>
      {missingPhotos > 0 && !isUpdating && <Body>{t.round.photosMissing(missingPhotos)}</Body>}
      {round.error && <Notice isProblem>{describeError(round.error)}</Notice>}
      {hasExpired ? <Notice isProblem>{t.expired.text}</Notice> : error !== null && <Notice isProblem>{`${savedAt ? `${t.round.updateFailed} ` : ''}${describeError(error)}`}</Notice>}
      {rows.length > 0 && <Body>{`${t.round.works(rows.length)}. ${here.state === 'on' ? t.round.sortedByDistance : here.state === 'off' ? t.round.sortedByDate : t.round.sortedWhileFinding}`}</Body>}
      {here.state === 'off' && <Button plain title={t.round.checkLocation} onPress={checkAgain} />}
    </View>
  )
  return (
    <View style={kit.fill}>
      <FlatList data={rows} keyExtractor={({ work }) => work.id} contentContainerStyle={styles.list} ListHeaderComponent={header}
        ListEmptyComponent={round.error || isUpdating ? undefined : <Body>{savedAt ? t.round.empty : t.round.emptyFirst}</Body>}
        renderItem={({ item }) => <Row row={item} labels={labels.get(item.work.id) ?? []} hasLocation={here.state === 'on'} onOpen={onOpen} />} />
      <Footer>{hasExpired ? <Button title={t.expired.button} onPress={onSignIn} /> : <Button title={isUpdating ? t.round.updating : t.round.update} disabled={isUpdating} onPress={update} />}</Footer>
    </View>
  )
}

function Row({ row: { work, metres, isOverdue }, labels, hasLocation, onOpen }: { row: RoundRow; labels: readonly string[]; hasLocation: boolean; onOpen: (workId: string) => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={() => onOpen(work.id)} style={({ pressed }) => [styles.row, isOverdue && styles.overdue, pressed && kit.pressed]}>
      <Text style={styles.name}>{workName(work)}</Text>
      {(isOverdue || work.returned || labels.length > 0) && (
        <View style={styles.tags}>
          {isOverdue && <Tag isProblem>{t.work.overdue}</Tag>}
          {work.returned && <Tag isProblem>{t.work.returned}</Tag>}
          {labels.map((label) => <Tag key={label} isProblem={label === t.reports.states.failed}>{label}</Tag>)}
        </View>
      )}
      <Fact label={t.work.village} value={valueText(work.villages.join(', '))} />
      <Fact label={t.work.status} value={work.status ? t.status[work.status] : t.notRecorded} />
      <Fact label={t.work.lastVisit} value={dayText(work.lastVisitAt)} />
      <Fact label={t.work.due} value={dayText(work.dueDate)} />
      {hasLocation && <Fact label={t.work.distance} value={distanceText(metres)} />}
    </Pressable>
  )
}
const styles = StyleSheet.create({
  list: { padding: 16, gap: 12 },
  header: { gap: 10 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  row: { minHeight: TOUCH, borderWidth: 2, borderColor: colors.line, borderRadius: 8, padding: 12, gap: 4, backgroundColor: colors.white },
  overdue: { borderColor: colors.halted },
  name: { fontSize: 21, fontWeight: '700', color: colors.ink },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
