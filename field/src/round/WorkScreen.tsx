import { Image, StyleSheet, View } from 'react-native'
import { useMemo } from 'react'
import { describeError } from '../api/errors'
import { dayText, pictureUri, valueText } from '../lib/format'
import { t } from '../strings'
import { Body, Button, Fact, Heading, Loading, Notice, Screen, Tag, Title } from '../ui/kit'
import { colors } from '../ui/theme'
import { workName, type Work } from './model'
import { ReportCard } from '../report/ReportsScreen'
import { useDrafts, useReports, useRound, useSavedPhoto } from './queries'

/** Reads only the round on this phone. A typed link to any other work finds nothing, and nothing is asked from the server. */
export default function WorkScreen({ workId, onReport, onBack }: { workId: string; onReport: () => void; onBack: () => void }) {
  const round = useRound()
  const reports = useReports()
  const drafts = useDrafts()
  if (round.isPending) return <Loading />
  const back = <Button plain title={t.back} onPress={onBack} />
  const work = round.data?.works.find(({ id }) => id === workId)
  if (!work) {
    return (
      <Screen action={back}>
        <Title>{round.error ? t.work.title : t.work.notYoursTitle}</Title>
        {round.error ? <Notice isProblem>{describeError(round.error)}</Notice> : <Body>{t.work.notYours}</Body>}
      </Screen>
    )
  }
  const { returned } = work
  const mine = reports.data?.filter((report) => report.workId === workId) ?? []
  const isAnswered = mine.some(({ payload }) => payload.correctsReportId !== null && payload.correctsReportId === returned?.reportId)
  const hasDraft = drafts.data?.includes(workId)
  return (
    <Screen action={<Button title={hasDraft ? t.report.goOn : returned && !isAnswered ? t.report.correct : t.report.start} onPress={onReport} />}>
      {returned && (
        <View accessibilityRole="alert" style={styles.returned}>
          <Heading>{t.work.returnedTitle}</Heading>
          <Fact label={t.work.reason} value={valueText(returned.reason)} />
          <Fact label={t.work.deadline} value={dayText(returned.deadline)} />
          {isAnswered && <Body strong>{t.work.isAnswered}</Body>}
        </View>
      )}
      <Title>{workName(work)}</Title>
      {hasDraft && <Tag>{t.reports.draft}</Tag>}
      <View>
        <Fact label={t.work.village} value={valueText(work.villages.join(', '))} />
        <Fact label={t.work.mandal} value={valueText(work.mandal)} />
        <Fact label={t.work.status} value={work.status ? t.status[work.status] : t.notRecorded} />
        {work.sourceStatus?.trim() && <Body>{t.work.source(work.sourceStatus)}</Body>}
        <Fact label={t.work.lastVisit} value={dayText(work.lastVisitAt)} />
        <Fact label={t.work.due} value={dayText(work.dueDate)} />
        <Body>{work.geometry ? t.work.locationSaved : t.work.locationMissing}</Body>
      </View>
      <Heading>{t.work.viewpoints}</Heading>
      {work.viewpoints.length === 0 && <Body>{t.work.noViewpoints}</Body>}
      {work.viewpoints.map((viewpoint) => <Viewpoint key={viewpoint.id} viewpoint={viewpoint} />)}
      {mine.length > 0 && <Heading>{t.reports.ofWork}</Heading>}
      {mine.map((report) => <ReportCard key={report.id} report={report} onEdit={onReport} />)}
      {back}
    </Screen>
  )
}

function Viewpoint({ viewpoint: { name, lastPhoto } }: { viewpoint: Work['viewpoints'][number] }) {
  return (
    <View style={styles.viewpoint}>
      <Body strong>{valueText(name)}</Body>
      <Body>{lastPhoto ? t.work.lastPhoto(dayText(lastPhoto.takenAt)) : t.work.noPhoto}</Body>
      {lastPhoto && <SavedPhoto photoId={lastPhoto.id} name={valueText(name)} />}
    </View>
  )
}
function SavedPhoto({ photoId, name }: { photoId: string; name: string }) {
  const { data, isPending } = useSavedPhoto(photoId)
  const uri = useMemo(() => (data ? pictureUri(data) : null), [data])
  if (isPending) return null
  return uri ? <Image source={{ uri }} accessibilityLabel={t.work.photoOf(name)} style={styles.photo} resizeMode="contain" /> : <Body>{t.work.photoNotSaved}</Body>
}
const styles = StyleSheet.create({
  returned: { borderWidth: 3, borderColor: colors.halted, backgroundColor: colors.haltedGround, borderRadius: 8, padding: 12, gap: 4 },
  viewpoint: { gap: 4, borderTopWidth: 1, borderColor: colors.line, paddingTop: 10 },
  photo: { width: '100%', height: 240, backgroundColor: colors.ground },
})
