import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Image, StyleSheet } from 'react-native'
import { describeError } from '../api/errors'
import { distanceText, pictureUri, timeText, valueText } from '../lib/format'
import { useSession } from '../session/SessionProvider'
import { t } from '../strings'
import { Body, Button, Fact, Loading, Notice, Screen, Title } from '../ui/kit'
import { colors } from '../ui/theme'
import { CheckNote } from './CheckScreen'
import { usePhotos } from './queries'
import { sha256 } from './shoot'

/** Shows a photo from the phone and computes its SHA-256 again, now. */
export default function SavedPhotoScreen({ photoId, onBack }: { photoId: string; onBack: () => void }) {
  const { user, store } = useSession()
  const photos = usePhotos()
  const file = useQuery({
    queryKey: [user.id, 'photos', 'file', photoId], gcTime: 0,
    queryFn: async () => { const bytes = await store.getPhotoFile(photoId); return bytes && { bytes, hash: await sha256(bytes) } },
  })
  const isSent = file.data?.bytes.length === 0
  const uri = useMemo(() => (file.data?.bytes.length ? pictureUri(file.data.bytes) : null), [file.data])
  if (photos.isPending || file.isPending) return <Loading />
  const record = photos.data?.find(({ clientPhotoUuid }) => clientPhotoUuid === photoId)
  const error = photos.error ?? file.error
  const isSame = file.data?.hash === record?.sha256
  return (
    <Screen action={<Button title={t.back} onPress={onBack} />}>
      <Title>{valueText(record?.viewpointName ?? null)}</Title>
      {isSent && !error && <Notice>{t.saved.sent}</Notice>}
      {(error || !record || (!uri && !isSent)) && <Notice isProblem>{error ? describeError(error) : t.saved.missing}</Notice>}
      {record && uri && (
        <>
          <Notice isProblem={!isSame}>{isSame ? t.saved.same : t.saved.changed}</Notice>
          <Image source={{ uri }} accessibilityLabel={t.saved.photo} style={styles.photo} resizeMode="contain" />
          <Fact label={t.saved.time} value={`${timeText(record.takenAt)} (${record.timeZone})`} />
          <Fact label={t.saved.location} value={record.location ? t.saved.place(String(record.location.latitude), String(record.location.longitude), distanceText(record.location.accuracyMetres)) : t.check.noFix} />
          {record.location && <Fact label={t.saved.fixTime} value={timeText(record.location.fixedAt)} />}
          <CheckNote check={record.check} fix={record.location} />
          {record.reviewReason && <Fact label={t.saved.reason} value={record.reviewReason} />}
          <Fact label={t.saved.hash} value={record.sha256} />
          <Body>{record.reportId ? t.saved.inReport : t.saved.notSent}</Body>
        </>
      )}
    </Screen>
  )
}
const styles = StyleSheet.create({ photo: { width: '100%', height: 360, backgroundColor: colors.ground } })
