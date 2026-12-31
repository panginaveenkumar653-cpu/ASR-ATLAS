import { useQueryClient } from '@tanstack/react-query'
import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application'
import { useRef, useState } from 'react'
import { AppError, describeError } from '../api/errors'
import PhotosStep from '../capture/PhotosStep'
import { usePhotos } from '../capture/queries'
import { dayText, indianDay } from '../lib/format'
import { workName } from '../round/model'
import { useReports, useRound } from '../round/queries'
import { useSession } from '../session/SessionProvider'
import { t } from '../strings'
import { useSync } from '../sync/SyncProvider'
import { Body, Button, Loading, Notice, Screen, Title } from '../ui/kit'
import type { VoiceField } from '../voice/model'
import { useNotes, useRecorder } from '../voice/useRecorder'
import VoiceNotes from '../voice/VoiceNotes'
import CheckStep from './CheckStep'
import DetailsStep from './DetailsStep'
import { buildPayload, findProblems, type Step } from './form'
import StatusStep from './StatusStep'
import { useDraft } from './useDraft'

interface Props { workId: string; onCamera: (viewpointId: string) => void; onPhoto: (photoId: string) => void; onReports: () => void; onRound: () => void; onBack: () => void }

/** One short flow: photos, status, details, check, save. */
export default function ReportScreen({ workId, onCamera, onPhoto, onReports, onRound, onBack }: Props) {
  const { user, store } = useSession()
  const cache = useQueryClient()
  const { syncNow } = useSync()
  const round = useRound()
  const allPhotos = usePhotos()
  const reports = useReports()
  const { draft, error, saveError, load, change, save, joinNote } = useDraft(workId)
  const allNotes = useNotes()
  const recorder = useRecorder(workId)
  const [state, setState] = useState<'open' | 'saving' | 'saved'>('open')
  const [problem, setProblem] = useState<unknown>(null)
  const isBusy = useRef(false)

  if (state === 'saved') {
    return (
      <Screen action={<Button title={t.report.toRound} onPress={onRound} />}>
        <Title>{t.report.savedTitle}</Title>
        <Notice>{t.report.savedText}</Notice>
        <Button plain title={t.reports.title} onPress={onReports} />
      </Screen>
    )
  }
  const failed = error ?? round.error ?? allPhotos.error ?? reports.error ?? allNotes.error
  if (failed) return <Screen action={<Button title={t.retry} onPress={load} />}><Title>{t.report.title}</Title><Notice isProblem>{describeError(failed)}</Notice><Button plain title={t.back} onPress={onBack} /></Screen>
  if (!draft || !round.data || !allPhotos.data || !reports.data || !allNotes.data) return <Loading />
  const work = round.data.works.find(({ id }) => id === workId)
  if (!work) return <Screen action={<Button plain title={t.back} onPress={onBack} />}><Title>{t.work.notYoursTitle}</Title><Body>{t.work.notYours}</Body></Screen>

  const { form } = draft
  const photos = allPhotos.data.filter((photo) => photo.workId === workId && photo.reportId === null)
  // A report that answers this return may be on the phone already. Then this one is a new weekly report.
  const { returned } = work
  const correctsReportId = returned && !reports.data.some(({ payload }) => payload.correctsReportId === returned.reportId) ? returned.reportId : null
  const goTo = (step: Step) => { void recorder.finish(); change({ step }) }
  const notes = allNotes.data.filter((note) => note.workId === workId)
  const thenRead = async (job: Promise<unknown>) => { await job; await cache.invalidateQueries({ queryKey: [user.id, 'notes'] }) }
  const noteActions = { edit: store.editNote, confirm: (id: string, field: VoiceField, text: string) => thenRead(joinNote(id, field, text)), tryAgain: async (id: string) => { await thenRead(store.retryNote(id)); syncNow() }, remove: (id: string) => thenRead(store.deleteNote(id)) }
  const voice = (field: VoiceField, label: string) => <VoiceNotes field={field} label={label} typed={form[field]} notes={notes} recorder={recorder} actions={noteActions} />
  const now = new Date()
  const problems = findProblems(form, work, photos, now, indianDay(now))
  const build = () => buildPayload(draft, work, photos, { savedAt: new Date().toISOString(), appVersion: nativeApplicationVersion && `${nativeApplicationVersion} (${nativeBuildVersion ?? '?'})`, correctsReportId })

  async function finish() {
    if (isBusy.current || problems.length > 0) return // a second quick tap does nothing
    isBusy.current = true
    setState('saving')
    setProblem(null)
    try {
      await store.saveReport(build(), form)
      setState('saved') // only now it is said
      for (const key of ['reports', 'photos', 'drafts']) void cache.invalidateQueries({ queryKey: [user.id, key] })
      syncNow()
    } catch (reason) {
      setProblem(reason)
      setState('open')
      isBusy.current = false
    }
  }

  const top = (
    <>
      <Title>{t.report.steps[form.step]}</Title>
      <Body>{workName(work)}</Body>
      {correctsReportId && returned && <Notice isProblem>{t.report.correcting(returned.reason?.trim() ? returned.reason : t.notRecorded, dayText(returned.deadline))}</Notice>}
      {saveError ? <><Notice isProblem>{t.report.draftNotSaved(saveError instanceof AppError ? describeError(saveError) : '')}</Notice><Button plain title={t.retry} onPress={() => void save()} /></> : <Body>{t.report.draftSaved}</Body>}
    </>
  )
  switch (form.step) {
    case 'photos': return <PhotosStep top={top} work={work} photos={photos} correcting={correctsReportId ? returned : null} onCamera={onCamera} onPhoto={onPhoto} onNext={() => goTo('status')} onBack={onBack} />
    case 'status': return <StatusStep top={top} work={work} form={form} change={change} onNext={() => goTo('details')} onBack={() => goTo('photos')} />
    case 'details': return <DetailsStep top={top} work={work} form={form} change={change} voice={voice} onNext={() => goTo('check')} onBack={() => goTo('status')} />
    case 'check': return <CheckStep top={top} work={work} photos={photos} openNotes={notes.length} problems={problems} payload={problems.length === 0 ? build() : null} isSaving={state === 'saving'} saveProblem={problem === null ? null : problem instanceof AppError ? describeError(problem) : t.errors.unknown} onGo={goTo} onSave={() => void finish()} onBack={() => goTo('details')} />
  }
}
