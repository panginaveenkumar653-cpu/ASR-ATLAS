import { useEffect, useRef, useState } from 'react'
import { Image, Linking, StyleSheet, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Location from 'expo-location'
import { deletePhotoFile } from '../device.js'
import { Body, Button, Notice, Title, timeText, valueText } from '../ui.js'

const FRESH_MS = 30000
const REMINDER = 'Do not include faces, or papers with personal details.'

// Live camera only. This app has no gallery or file button, and no permission to read them.
export default function CameraScreen({ viewpoint, overlay, isBaseline, onDone, onCancel }) {
  const [permission, askCamera] = useCameraPermissions()
  const camera = useRef(null)
  const latestFix = useRef(null)
  const [fix, setFix] = useState(null)
  const [gpsProblem, setGpsProblem] = useState('')
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [shot, setShot] = useState(null)

  // Start GPS with the camera, because a first fix can take a while in the hills.
  useEffect(() => {
    let subscription
    let closed = false
    async function start() {
      const { granted } = await Location.requestForegroundPermissionsAsync()
      if (!granted) return setGpsProblem('Location permission is off. The report will say GPS is missing.')
      const started = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Highest, timeInterval: 2000, distanceInterval: 0 },
        (position) => {
          latestFix.current = { position, arrived: Date.now() }
          setFix(position)
        },
      )
      if (closed) started.remove()
      else subscription = started
    }
    start().catch(() => setGpsProblem('GPS did not start. Turn on Location in the phone settings.'))
    return () => { closed = true; subscription?.remove() }
  }, [])

  async function takePhoto() {
    setBusy(true)
    setProblem('')
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.6, exif: false })
      const time = new Date()
      const held = latestFix.current
      const position = held && time.getTime() - held.arrived <= FRESH_MS ? held.position : null
      setShot({
        uri: photo.uri,
        recordedAt: time.toISOString(),
        utcOffsetMinutes: -time.getTimezoneOffset(),
        location: position && {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMetres: position.coords.accuracy,
          fixedAt: new Date(position.timestamp).toISOString(),
          isMocked: position.mocked === true,
        },
      })
    } catch {
      setProblem('The photo was not taken. Try again.')
    }
    setBusy(false)
  }

  function retake() {
    deletePhotoFile(shot.uri)
    setShot(null)
    setReady(false)
  }

  if (!permission) return <Body>Checking camera permission…</Body>
  if (!permission.granted) {
    return (
      <>
        <Title>Camera needed</Title>
        <Body>Reports use live photos taken in this app.</Body>
        {permission.canAskAgain
          ? <Button title="Allow camera" onPress={askCamera} />
          : <Button title="Open phone settings" onPress={() => Linking.openSettings()} />}
        <Button plain title="Back" onPress={onCancel} />
      </>
    )
  }

  if (shot) {
    return (
      <>
        <Title>Check the photo</Title>
        <Image source={{ uri: shot.uri }} style={styles.frame} accessibilityLabel="The photo you just took" />
        <Notice problem>{REMINDER} If there are any, retake the photo.</Notice>
        <Body>Taken: {timeText(shot.recordedAt)}</Body>
        <Body>{shot.location ? `GPS accurate to about ${Math.round(shot.location.accuracyMetres)} m` : 'GPS: not available for this photo'}</Body>
        <Button title="Use this photo" onPress={() => onDone(shot)} />
        <Button plain title="Retake" onPress={retake} />
      </>
    )
  }

  return (
    <>
      <Title>{valueText(viewpoint.name)}</Title>
      <Notice>{isBaseline ? 'First photo from this viewpoint. It will be saved as the baseline.'
        : overlay ? 'Line up the view with the faint earlier photo.'
          : 'An earlier photo exists but is not on this phone. Stand at the usual place.'}</Notice>
      <View style={styles.frame}>
        <CameraView
          ref={camera} style={StyleSheet.absoluteFill} facing="back" ratio="4:3"
          onCameraReady={() => setReady(true)} onMountError={() => setProblem('The camera did not start. Close other camera apps and try again.')}
        />
        {overlay ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Image source={{ uri: `data:image/jpeg;base64,${overlay}` }} style={[StyleSheet.absoluteFill, styles.faint]} accessible={false} />
          </View>
        ) : null}
      </View>
      <Body>{REMINDER}</Body>
      <Body>{gpsProblem || (fix ? `GPS ready, accurate to about ${Math.round(fix.coords.accuracy)} m` : 'Finding GPS… You can wait, or take the photo without it.')}</Body>
      {problem ? <Notice problem>{problem}</Notice> : null}
      <Button title={busy ? 'Taking photo…' : 'Take photo'} disabled={!ready || busy} onPress={takePhoto} />
      <Button plain title="Back" disabled={busy} onPress={onCancel} />
    </>
  )
}

const styles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 3 / 4, backgroundColor: '#000', borderRadius: 6, overflow: 'hidden', marginVertical: 8 },
  faint: { opacity: 0.35 },
})
