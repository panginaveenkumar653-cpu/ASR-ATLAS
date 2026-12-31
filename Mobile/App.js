import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, AppState, BackHandler, KeyboardAvoidingView, ScrollView, StyleSheet, Text } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import * as Crypto from 'expo-crypto'
import * as Network from 'expo-network'
import { fetch } from 'expo/fetch'
import { API_URL, TEST_BUILD } from './src/config.js'
import { clearCameraFiles, clearSession, deletePhotoFile, loadSession, openStore, readPhoto, saveSession, sha256 } from './src/device.js'
import { createApi, describeError } from './src/logic/api.js'
import { toBase64 } from './src/logic/base64.js'
import { buildReport } from './src/logic/report.js'
import { createSync, retryDelay } from './src/logic/sync.js'
import CameraScreen from './src/screens/CameraScreen.js'
import LoginScreen from './src/screens/LoginScreen.js'
import QueueScreen from './src/screens/QueueScreen.js'
import ReportScreen from './src/screens/ReportScreen.js'
import WorkScreen from './src/screens/WorkScreen.js'
import WorksScreen from './src/screens/WorksScreen.js'
import { Body, Button, Notice, Title, colors } from './src/ui.js'

const addressProblem = !API_URL ? 'The server address is missing from this build.'
  : !TEST_BUILD && !API_URL.startsWith('https://') ? 'This build must use an https server address.' : ''

export default function App() {
  const [phase, setPhase] = useState({ name: 'starting' })

  // Opens the user's own encrypted store. It works without a connection.
  const open = useCallback(async (session) => {
    const store = await openStore(session.user.userId)
    const api = createApi({ baseUrl: API_URL, fetch, token: session.token })
    setPhase({ name: 'ready', session, store, api, sync: createSync({ store, api }) })
  }, [])

  useEffect(() => {
    async function start() {
      clearCameraFiles()
      const session = await loadSession()
      if (session) await open(session)
      else setPhase({ name: 'signed-out' })
    }
    start().catch((error) => setPhase({ name: 'failed', text: error.message }))
  }, [open])

  async function signIn(username, password) {
    const session = await createApi({ baseUrl: API_URL, fetch }).signIn(username, password)
    if (session.user.role !== 'engineer') throw new Error('This app is for field engineers. Use the website instead.')
    await saveSession(session)
    await open(session)
  }

  async function signOut() {
    phase.api.signOut().catch(() => {}) // the token is removed from the phone in any case
    await clearSession()
    setPhase({ name: 'signed-out' })
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.page}>
        <StatusBar style="dark" />
        {TEST_BUILD ? <Text style={styles.test}>TEST BUILD: reports are marked as test entries</Text> : null}
        {addressProblem ? <Notice problem>{addressProblem}</Notice> : null}
        {phase.name === 'starting' ? <ActivityIndicator size="large" color={colors.forest} /> : null}
        {phase.name === 'failed' ? <Page><Title>The app cannot open its storage</Title><Notice problem>{phase.text}</Notice><Body>Do not uninstall the app: reports waiting to sync would be lost. Contact the district office.</Body></Page> : null}
        {phase.name === 'signed-out' ? <Page><LoginScreen onSignIn={signIn} /></Page> : null}
        {phase.name === 'ready' ? <Main key={phase.session.token} {...phase} onSignIn={signIn} onSignOut={signOut} /> : null}
      </SafeAreaView>
    </SafeAreaProvider>
  )
}

const Page = ({ children }) => (
  <KeyboardAvoidingView behavior="padding" style={styles.fill}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">{children}</ScrollView>
  </KeyboardAvoidingView>
)

function Main({ session, store, sync, onSignIn, onSignOut }) {
  const [screen, setScreen] = useState({ name: 'works' })
  const [works, setWorks] = useState(null)
  const [reports, setReports] = useState([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const failures = useRef(0)
  const timer = useRef(null)
  const closed = useRef(false)
  const syncing = useRef(false)
  const askedAgain = useRef(false)

  const reload = useCallback(async () => {
    const [nextWorks, nextReports] = [await store.getWorks(), await store.listReports()]
    if (closed.current) return
    setWorks(nextWorks)
    setReports(nextReports)
  }, [store])

  // Sends waiting reports, then updates the works. Safe to call at any time.
  const syncAll = useCallback(async ({ manual }) => {
    // Something was saved or changed during a sync: go round once more afterwards.
    if (syncing.current) { askedAgain.current = true; return }
    syncing.current = true
    askedAgain.current = false
    clearTimeout(timer.current)
    setBusy(true)
    let text = null
    let problem = null
    try {
      const result = await sync.syncReports({ manual })
      problem = result.problem
      if (!problem) {
        const { missing } = await sync.downloadWorks()
        if (missing > 0) text = `Works updated. ${missing} earlier photo(s) did not download.`
      }
    } catch (error) {
      problem = error.kind ?? 'unknown'
    }
    syncing.current = false
    if (closed.current) return
    await reload()
    setBusy(false)
    setNeedsSignIn(problem === 'signed-out')
    if (problem) setMessage({ problem: true, text: `${describeError({ kind: problem })} Your reports are safe on this phone.` })
    else setMessage(text ? { problem: true, text } : manual ? { text: '✓ Up to date.' } : null)
    failures.current = problem ? failures.current + 1 : 0
    if (!problem && askedAgain.current) return syncAll({ manual: false })
    // Keep retrying while the app is open. Signing in again needs the user.
    if (problem && problem !== 'signed-out') timer.current = setTimeout(() => syncAll({ manual: false }), retryDelay(failures.current))
  }, [sync, reload])

  useEffect(() => {
    closed.current = false
    reload().then(() => syncAll({ manual: false }))
    const network = Network.addNetworkStateListener(({ isInternetReachable }) => { if (isInternetReachable) syncAll({ manual: false }) })
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') syncAll({ manual: false }) })
    return () => { closed.current = true; clearTimeout(timer.current); network.remove(); app.remove() }
  }, [reload, syncAll])

  const work = works?.works.find((item) => item.stableId === screen.workId)
  const goHome = useCallback(() => setScreen({ name: 'works' }), [])
  const discard = useCallback(() => {
    Alert.alert('Discard this report?', 'The photo and answers will be lost.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => { if (screen.capture.uri) deletePhotoFile(screen.capture.uri); setScreen({ name: 'work', workId: screen.workId }) } },
    ])
  }, [screen])

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen.name === 'works') return false
      if (screen.name === 'report') discard()
      else if (screen.name === 'camera') setScreen({ name: 'work', workId: screen.workId })
      else goHome()
      return true
    })
    return () => back.remove()
  }, [screen, discard, goHome])

  async function startCapture(viewpoint, replacesReportId) {
    const last = viewpoint.lastPhoto
    let overlay = last ? await store.getOverlay(last.photoId) : null
    if (!last) {
      // Offline for two weeks: last week's photo may still be only on this phone.
      const local = await store.latestLocalPhotoFor(viewpoint.viewpointId)
      if (local) overlay = toBase64(local.photo)
    }
    // The work is kept with the screen, so an update in between cannot remove it.
    setScreen({ name: 'camera', work, workId: work.stableId, limitMetres: works.distanceFlagMetres, viewpoint, replacesReportId, overlay, isBaseline: !last && !overlay })
  }

  // The UUID is made once, when the form opens. Tapping Save twice cannot make two reports.
  const openForm = (capture, from) => setScreen({ ...from, name: 'report', capture, reportId: Crypto.randomUUID() })

  async function saveReport(form) {
    const { capture, viewpoint, replacesReportId, reportId, limitMetres } = screen
    const photo = capture.uri ? await readPhoto(capture.uri) : null
    const payload = buildReport({
      form,
      capture: { ...capture, photoSha256: photo ? await sha256(photo) : null },
      work: screen.work, viewpoint, user: session.user, limitMetres, replacesReportId, isTest: TEST_BUILD,
    })
    await store.saveReport({ id: reportId, payload, photo }) // saved BEFORE any network call
    if (capture.uri) deletePhotoFile(capture.uri)
    await reload()
    setMessage({ text: '✓ Saved on this phone. Pending sync.' })
    setScreen({ name: 'queue' })
    syncAll({ manual: false })
  }

  function askSignOut() {
    const waiting = reports.filter((report) => report.status !== 'sent').length
    Alert.alert('Sign out?', waiting > 0
      ? `${waiting} report(s) are not sent yet. They stay locked on this phone until you sign in again here. Do not uninstall the app.`
      : 'You need a connection to sign in again.', [
      { text: 'Stay signed in', style: 'cancel' }, { text: 'Sign out', onPress: onSignOut },
    ])
  }

  return (
    <Page key={screen.name}>
      {needsSignIn && screen.name !== 'sign-in' ? (
        <>
          <Notice problem>Your session has ended. You can keep working. Sign in again to send reports.</Notice>
          {['works', 'queue'].includes(screen.name) ? <Button title="Sign in again" onPress={() => setScreen({ name: 'sign-in' })} /> : null}
        </>
      ) : null}
      {screen.name === 'sign-in' ? <LoginScreen onSignIn={onSignIn} onCancel={goHome} /> : null}
      {screen.name === 'works' ? (
        <WorksScreen
          user={session.user} works={works} reports={reports} busy={busy} message={message} onSignOut={askSignOut}
          onOpen={(workId) => setScreen({ name: 'work', workId })} onQueue={() => setScreen({ name: 'queue' })} onRefresh={() => syncAll({ manual: true })}
        />
      ) : null}
      {screen.name === 'queue' ? <QueueScreen reports={reports} works={works} busy={busy} message={message} onSync={() => syncAll({ manual: true })} onBack={goHome} /> : null}
      {screen.name === 'work' && work ? (
        <WorkScreen
          work={work} reports={reports.filter((report) => report.workId === work.stableId)} onCapture={startCapture} onBack={goHome}
          onReportWithoutPhoto={() => openForm({
            uri: null, recordedAt: new Date().toISOString(), utcOffsetMinutes: -new Date().getTimezoneOffset(), location: null, isBaseline: false,
          }, { work, workId: work.stableId, limitMetres: works.distanceFlagMetres, viewpoint: null, replacesReportId: null })}
        />
      ) : null}
      {screen.name === 'camera' ? (
        <CameraScreen
          viewpoint={screen.viewpoint} overlay={screen.overlay} isBaseline={screen.isBaseline}
          onDone={(shot) => openForm({ ...shot, isBaseline: screen.isBaseline }, screen)} onCancel={() => setScreen({ name: 'work', workId: screen.workId })}
        />
      ) : null}
      {screen.name === 'report' ? <ReportScreen work={screen.work} capture={screen.capture} limitMetres={screen.limitMetres} onSave={saveReport} onCancel={discard} /> : null}
      {screen.name === 'work' && !work ? <><Notice problem>This work is no longer assigned to you.</Notice><Button title="Back to my works" onPress={goHome} /></> : null}
    </Page>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.ground },
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
  test: { backgroundColor: '#5b21b6', color: '#fff', fontWeight: '700', textAlign: 'center', padding: 8, fontSize: 16 },
})
