import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application'
import { useEffect, useMemo, useState } from 'react'
import { Image, StyleSheet, TextInput, View } from 'react-native'
import { AppError, describeError } from '../api/errors'
import { distanceText, pictureUri, timeText, valueText } from '../lib/format'
import { workName, type Work } from '../round/model'
import { useSession } from '../session/SessionProvider'
import { t } from '../strings'
import { Body, Button, Notice, Screen, styles as kit, Title } from '../ui/kit'
import { colors } from '../ui/theme'
import type { Viewpoint } from './CameraScreen'
import { checkLocation, needsReason, type Fix, type GpsCheck, type Limits } from './model'
import { useSavePhoto } from './queries'
import type { Shot } from './shoot'
import type { Live } from './useLiveLocation'

interface Props { shot: Shot; location: Promise<Fix | null>; work: Work; viewpoint: Viewpoint; limits: Limits | null; live: Live; onAgain: () => void; onSaved: () => void }

/** After the photo: what the phone found, and the choice between a new photo and this one. */
export default function CheckScreen({ shot, location, work, viewpoint, limits, live, onAgain, onSaved }: Props) {
  const { user } = useSession()
  const save = useSavePhoto()
  const [fix, setFix] = useState<Fix | null | undefined>(undefined) // undefined: still waiting
  const [reason, setReason] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const uri = useMemo(() => pictureUri(shot.bytes), [shot])
  useEffect(() => { let isHere = true; void location.then((found) => { if (isHere) setFix(found) }); return () => { isHere = false } }, [location])

  const check = fix === undefined ? null : checkLocation(fix, work.geometry, limits)
  const mustExplain = check !== null && needsReason(check)
  const warnings = shot.quality?.warnings ?? []
  const isGood = check?.result === 'near' && warnings.length === 0

  async function keep() {
    if (!check || fix === undefined || isSaving) return
    setIsSaving(true)
    setProblem(null)
    const { bytes, ...facts } = shot
    try {
      await save({
        ...facts, workId: work.id, viewpointId: viewpoint.id, viewpointName: viewpoint.name, userId: user.id,
        location: fix, check, needsReview: check.result !== 'near', reviewReason: mustExplain ? reason.trim() : null,
        appVersion: nativeApplicationVersion && `${nativeApplicationVersion} (${nativeBuildVersion ?? '?'})`,
      }, bytes)
      onSaved()
    } catch (error) {
      setIsSaving(false)
      setProblem(error instanceof AppError ? describeError(error) : t.check.notSaved)
    }
  }
  const keepButton = <Button plain={!isGood} title={isSaving ? t.check.saving : check && check.result !== 'near' ? t.check.review : warnings.length > 0 ? t.check.keep : t.check.save} disabled={!check || isSaving || (mustExplain && !reason.trim())} onPress={() => void keep()} />
  const againButton = <Button plain={isGood || !check} title={t.check.again} disabled={isSaving} onPress={onAgain} />
  return (
    <Screen action={isGood || !check ? keepButton : againButton}>
      <Title>{valueText(viewpoint.name)}</Title>
      <Body>{workName(work)}</Body>
      {problem && <Notice isProblem>{problem}</Notice>}
      {warnings.map((warning) => <Notice key={warning} isProblem>{t.check[warning]}</Notice>)}
      {check ? <CheckNote check={check} fix={fix ?? null} live={live} /> : <Notice>{t.check.locating}</Notice>}
      {mustExplain && (
        <View>
          <Body strong>{t.check.reason}</Body>
          <TextInput accessibilityLabel={t.check.reason} style={kit.input} value={reason} onChangeText={setReason} multiline maxLength={500} />
        </View>
      )}
      {!isGood && check && keepButton}
      <Image source={{ uri }} accessibilityLabel={t.check.photo} style={styles.photo} resizeMode="contain" />
      <Body>{t.check.takenAt(timeText(shot.takenAt))}</Body>
      <Body>{t.check.faces}</Body>
      {(isGood || !check) && againButton}
    </Screen>
  )
}

export function CheckNote({ check: { result, distanceMetres, limitMetres }, fix, live }: { check: GpsCheck; fix: Fix | null; live?: Live }) {
  const [distance, limit, accuracy] = [distanceText(distanceMetres), distanceText(limitMetres), distanceText(fix?.accuracyMetres ?? null)]
  if (result === 'near') return <Notice>{t.check.near(distance, accuracy)}</Notice>
  const cause = live?.state === 'denied' ? t.gps.denied : live?.state === 'off' ? t.gps.off : t.check.noFixHelp
  return <Notice isProblem>{result === 'far' ? t.check.far(distance, limit, accuracy) : result === 'weak' ? t.check.weak(accuracy) : result === 'mock' ? t.check.mock : result === 'notChecked' ? (distanceMetres === null ? t.check.noWorkLocation : t.check.noLimit(distance)) : live ? `${t.check.noFix} ${cause}` : t.check.noFix}</Notice>
}
const styles = StyleSheet.create({ photo: { width: '100%', height: 320, backgroundColor: colors.ground } })
