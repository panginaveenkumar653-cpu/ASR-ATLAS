import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describeError } from '../api/errors'
import { dayText, timeText, valueText } from '../lib/format'
import { workName } from '../round/model'
import { useDrafts, useReports, useRound } from '../round/queries'
import { useSession } from '../session/SessionProvider'
import { isWaiting, type SavedReport } from '../storage/store'
import { t } from '../strings'
import { useSync } from '../sync/SyncProvider'
import { Body, Button, Fact, Heading, Loading, Notice, Screen, Tag, Title } from '../ui/kit'
import { colors } from '../ui/theme'
import ReportFacts from './ReportFacts'

/** Every report made on this phone, newest first. */
export default function ReportsScreen({ onEdit, onSignIn, onBack }: { onEdit: (workId: string) => void; onSignIn: () => void; onBack: () => void }) {
  const { hasExpired } = useSession()
  const reports = useReports()
  const { isSyncing, syncNow } = useSync()
  if (reports.isPending) return <Loading />
  const waiting = reports.data?.filter(isWaiting).length ?? 0
  const back = (isPlain: boolean) => <Button plain={isPlain} title={t.back} onPress={onBack} />
  const isIdle = waiting === 0
  return (
    <Screen action={isIdle ? back(false) : hasExpired ? <Button title={t.expired.button} onPress={onSignIn} /> : <Button title={isSyncing ? t.reports.syncing : t.reports.syncNow} disabled={isSyncing} onPress={syncNow} />}>
      <Title>{t.reports.title}</Title>
      <Body strong>{t.bar.waiting(waiting)}</Body>
      {!isIdle && hasExpired && <Notice isProblem>{t.expired.text}</Notice>}
      {reports.error && <Notice isProblem>{describeError(reports.error)}</Notice>}
      {reports.data?.length === 0 && <Body>{t.reports.none}</Body>}
      {reports.data?.map((report) => <ReportCard key={report.id} report={report} onEdit={onEdit} />)}
      {!isIdle && back(true)}
    </Screen>
  )
}

export function ReportCard({ report, onEdit }: { report: SavedReport; onEdit: (workId: string) => void }) {
  const { user, store } = useSession()
  const cache = useQueryClient()
  const { syncNow } = useSync()
  const round = useRound()
  const drafts = useDrafts()
  const [isOpen, setIsOpen] = useState(false)
  const [problem, setProblem] = useState<unknown>(null)
  const { id, workId, state, createdAt, sentAt, nextTryAt, review, payload } = report
  const work = round.data?.works.find((one) => one.id === workId)
  const why = report.problem && (report.problem.message ? t.reports.serverSaid(report.problem.message) : t.errors[report.problem.kind as keyof typeof t.errors] ?? t.errors.unknown)
  const act = (job: Promise<unknown>, after: () => void) => {
    setProblem(null)
    job.then(async () => {
      await Promise.all(['reports', 'photos', 'drafts'].map((key) => cache.invalidateQueries({ queryKey: [user.id, key] })))
      after()
    }).catch(setProblem)
  }
  return (
    <View style={styles.card}>
      <Heading>{work ? workName(work) : t.reports.otherWork(workId)}</Heading>
      <Tag isProblem={state === 'failed' || state === 'Returned'}>{t.reports.states[state]}</Tag>
      {payload.correctsReportId && <Body>{t.reports.isCorrection}</Body>}
      <Fact label={t.reports.savedAt} value={timeText(createdAt)} />
      {sentAt && <Fact label={t.reports.sentAt} value={timeText(sentAt)} />}
      {why && isWaiting(report) && <Notice isProblem={state === 'failed'}>{why}</Notice>}
      {state === 'pending' && nextTryAt !== null && nextTryAt > 0 && <Body>{t.reports.nextTry(timeText(new Date(nextTryAt).toISOString()))}</Body>}
      {review?.state === 'Returned' && <><Fact label={t.work.reason} value={valueText(review.reason)} /><Fact label={t.work.deadline} value={dayText(review.deadline)} /></>}
      {problem !== null && <Notice isProblem>{describeError(problem)}</Notice>}
      {state === 'failed' && (
        <>
          <Body>{t.reports.failedHelp}</Body>
          <Button plain title={t.reports.tryAgain} onPress={() => act(store.tryAgain(id), syncNow)} />
          {work && !drafts.data?.includes(workId) && <Button plain title={t.reports.edit} onPress={() => act(store.reopenReport(id), () => onEdit(workId))} />}
        </>
      )}
      {isOpen && <ReportFacts payload={payload} />}
      <Button plain title={isOpen ? t.reports.hide : t.reports.show} onPress={() => setIsOpen(!isOpen)} />
    </View>
  )
}
const styles = StyleSheet.create({ card: { gap: 8, borderWidth: 2, borderColor: colors.line, borderRadius: 8, padding: 12, alignItems: 'stretch' } })
