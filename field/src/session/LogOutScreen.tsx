import { useState } from 'react'
import { t } from '../strings'
import { usePhotos } from '../capture/queries'
import { useDrafts, useReports } from '../round/queries'
import { isWaiting } from '../storage/store'
import { Body, Button, Notice, Screen, Title } from '../ui/kit'
import { useIsOnline } from '../ui/network'
import { useNotes } from '../voice/useRecorder'
import { useSessionState } from './SessionProvider'

export default function LogOutScreen({ onBack }: { onBack: () => void }) {
  const { logOut } = useSessionState()
  const reports = useReports().data?.filter(isWaiting)
  const photos = usePhotos().data?.filter(({ reportId }) => reportId === null)
  const { data: drafts } = useDrafts()
  const { data: notes } = useNotes()
  const isOnline = useIsOnline()
  const [isBusy, setIsBusy] = useState(false)
  const waiting = [reports?.length ? t.logout.waiting(reports.length) : '', drafts?.length ? t.logout.drafts(drafts.length) : '', photos?.length ? t.logout.photos(photos.length) : '', notes?.length ? t.voice.onPhone(notes.length) : ''].filter(Boolean)
  // The number must be known before anyone can log out.
  return (
    <Screen action={<Button title={t.logout.cancel} disabled={isBusy} onPress={onBack} />}>
      <Title>{t.logout.title}</Title>
      {waiting.length > 0 && <Notice isProblem>{[...waiting, t.logout.kept].join(' ')}</Notice>}
      <Body>{isOnline ? t.logout.plain : t.logout.needsSignal}</Body>
      <Button plain title={t.logout.button} disabled={isBusy || !reports || !photos || !drafts || !notes} onPress={() => { setIsBusy(true); void logOut() }} />
    </Screen>
  )
}
