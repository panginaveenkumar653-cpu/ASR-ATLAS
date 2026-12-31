import Slider from '@react-native-community/slider'
import { useMemo, useState } from 'react'
import { Image, Linking, StyleSheet, View } from 'react-native'
import { Camera, useCameraDevice, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera'
import { describeError } from '../api/errors'
import { dayText, distanceText, pictureUri, valueText } from '../lib/format'
import type { Work } from '../round/model'
import { useRound, useSavedPhoto } from '../round/queries'
import { t } from '../strings'
import { Body, Button, Footer, Loading, Notice, Screen, styles as kit, Title } from '../ui/kit'
import { colors, TOUCH } from '../ui/theme'
import { useIsForeground } from '../ui/useIsForeground'
import CheckScreen from './CheckScreen'
import { isWeak, type Fix, type Limits } from './model'
import { useLimits } from './queries'
import { shoot, type Shot } from './shoot'
import { openLocationSettings, useLiveLocation, type Live } from './useLiveLocation'

export type Viewpoint = Work['viewpoints'][number]

export default function CameraScreen({ workId, viewpointId, onDone }: { workId: string; viewpointId: string; onDone: () => void }) {
  const round = useRound()
  const limits = useLimits()
  const permission = useCameraPermission()
  const back = <Button plain title={t.back} onPress={onDone} />
  if (round.isPending || limits.isPending) return <Loading />
  const work = round.data?.works.find(({ id }) => id === workId)
  const viewpoint = work?.viewpoints.find(({ id }) => id === viewpointId)
  if (!work || !viewpoint) return <Screen action={back}><Title>{t.work.notYoursTitle}</Title><Body>{t.work.notYours}</Body></Screen>
  if (!permission.hasPermission) {
    return (
      <Screen action={permission.canRequestPermission ? <Button title={t.camera.allow} onPress={() => void permission.requestPermission()} /> : <Button title={t.camera.settings} onPress={() => void Linking.openSettings()} />}>
        <Title>{t.camera.deniedTitle}</Title>
        <Body>{permission.canRequestPermission ? t.camera.why : t.camera.denied}</Body>
        {back}
      </Screen>
    )
  }
  return <LiveCamera work={work} viewpoint={viewpoint} limits={limits.data ?? null} onDone={onDone} />
}

function LiveCamera({ work, viewpoint, limits, onDone }: { work: Work; viewpoint: Viewpoint; limits: Limits | null; onDone: () => void }) {
  const device = useCameraDevice('back')
  // Large enough to see the work, small enough to send on a weak signal.
  const output = usePhotoOutput({ containerFormat: 'jpeg', targetResolution: PHOTO_SIZE, quality: 0.85 })
  const outputs = useMemo(() => [output], [output])
  const isForeground = useIsForeground()
  const { live, compass, freshFix, restart } = useLiveLocation()
  const earlier = useEarlier(viewpoint)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [rotation, setRotation] = useState(0)
  const [isReady, setIsReady] = useState(false)
  const [isTaking, setIsTaking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [taken, setTaken] = useState<{ shot: Shot; location: Promise<Fix | null> } | null>(null)

  async function take() {
    if (isTaking) return
    setIsTaking(true)
    setProblem(null)
    const location = freshFix() // asked for at the moment of the photo
    try {
      setTaken({ shot: await shoot(output, compass.current), location })
    } catch {
      setProblem(t.camera.failed)
    } finally { setIsTaking(false) }
  }
  if (taken) return <CheckScreen {...taken} work={work} viewpoint={viewpoint} limits={limits} live={live} onAgain={() => { setIsReady(false); setTaken(null) }} onSaved={onDone} />
  if (!device) return <Screen action={<Button plain title={t.back} onPress={onDone} />}><Title>{t.camera.title}</Title><Notice isProblem>{t.camera.none}</Notice></Screen>
  return (
    <View style={kit.fill}>
      <View style={styles.top}>
        <Body strong>{valueText(viewpoint.name)}</Body>
        <LocationLine live={live} limits={limits} onRetry={restart} />
        {problem && <Notice isProblem>{problem}</Notice>}
      </View>
      <View style={styles.space} onLayout={({ nativeEvent: { layout } }) => { const width = Math.min(layout.width, layout.height * 0.75); setBox({ width, height: width / 0.75 }) }}>
        <View style={box}>
          <Camera style={StyleSheet.absoluteFill} device={device} outputs={outputs} isActive={isForeground} resizeMode="contain" enableNativeTapToFocusGesture
            onStarted={() => setIsReady(true)} onStopped={() => setIsReady(false)} onError={() => setProblem(t.camera.failed)} onUIRotationChanged={setRotation} />
          {earlier.uri && earlier.isOn && <Earlier uri={earlier.uri} label={earlier.label} opacity={earlier.opacity} box={box} rotation={rotation} />}
        </View>
      </View>
      <Footer>
        {earlier.controls}
        <Body>{t.camera.safety}</Body>
        <View style={styles.row}>
          <Button plain title={t.back} onPress={onDone} />
          <View style={styles.grow}><Button title={isTaking ? t.camera.taking : isReady ? t.camera.take : t.camera.starting} disabled={isTaking || !isReady} onPress={() => void take()} /></View>
        </View>
      </Footer>
    </View>
  )
}
const PHOTO_SIZE = { width: 2048, height: 1536 }

/** The last photo from the same place. */
function useEarlier({ lastPhoto }: Viewpoint) {
  const [isOn, setIsOn] = useState(true)
  const [opacity, setOpacity] = useState(0.35)
  const saved = useSavedPhoto(lastPhoto?.id ?? '')
  const uri = useMemo(() => (saved.data ? pictureUri(saved.data) : null), [saved.data])
  const label = t.camera.earlier(dayText(lastPhoto?.takenAt ?? null))
  const controls = !lastPhoto ? <Body strong>{t.camera.first}</Body> : saved.isPending ? null : !uri ? <Body strong>{saved.error ? describeError(saved.error) : t.work.photoNotSaved}</Body> : (
    <View>
      <Body>{label}</Body>
      <View style={styles.row}>
        {isOn && <Slider style={styles.slider} accessibilityLabel={t.camera.opacity} minimumValue={0.1} maximumValue={0.8} step={0.05} value={opacity} onValueChange={setOpacity} minimumTrackTintColor={colors.brand} maximumTrackTintColor={colors.muted} thumbTintColor={colors.brand} />}
        <Button plain title={isOn ? t.camera.hideEarlier : t.camera.showEarlier} onPress={() => setIsOn(!isOn)} />
      </View>
    </View>
  )
  return { uri, label, isOn, opacity, controls }
}
/** Faint, over the live picture. It is a view on the screen only, turned with the phone. */
function Earlier({ uri, label, opacity, box, rotation }: { uri: string; label: string; opacity: number; box: { width: number; height: number }; rotation: number }) {
  const size = rotation % 180 === 0 ? box : { width: box.height, height: box.width }
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image source={{ uri }} accessibilityLabel={label} resizeMode="contain"
        style={[styles.earlier, size, { opacity, left: (box.width - size.width) / 2, top: (box.height - size.height) / 2, transform: [{ rotate: `${rotation}deg` }] }]} />
    </View>
  )
}

function LocationLine({ live, limits, onRetry }: { live: Live; limits: Limits | null; onRetry: () => void }) {
  if (live.state === 'denied') return <><Notice isProblem>{t.gps.denied}</Notice><Button plain title={t.gps.allow} onPress={onRetry} /></>
  if (live.state === 'off') return <><Notice isProblem>{t.gps.off}</Notice><Button plain title={t.gps.turnOn} onPress={openLocationSettings} /></>
  if (live.isApproximate) return <><Notice isProblem>{t.gps.approximate}</Notice><Button plain title={t.gps.allowPrecise} onPress={onRetry} /></>
  if (live.state !== 'on') return <Body>{t.gps.searching}</Body>
  const accuracy = distanceText(live.fix.accuracyMetres)
  if (!isWeak(live.fix, limits)) return <Body>{t.gps.accuracy(accuracy)}</Body>
  return <><Notice isProblem>{t.gps.weak(accuracy)}</Notice><Button plain title={t.gps.retry} onPress={onRetry} /></>
}
const styles = StyleSheet.create({
  top: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  space: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  earlier: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  slider: { flex: 1, height: TOUCH },
})
