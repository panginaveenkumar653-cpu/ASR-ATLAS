import { NavigationContainer, type LinkingOptions } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StatusBar as SystemBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { describeError } from './api/errors'
import { apiUrl } from './lib/env'
import CameraScreen from './capture/CameraScreen'
import SavedPhotoScreen from './capture/SavedPhotoScreen'
import ReportScreen from './report/ReportScreen'
import ReportsScreen from './report/ReportsScreen'
import { useReports } from './round/queries'
import RoundScreen from './round/RoundScreen'
import RoundUpdater from './round/RoundUpdater'
import WorkScreen from './round/WorkScreen'
import LogOutScreen from './session/LogOutScreen'
import SessionProvider, { useSession, useSessionState } from './session/SessionProvider'
import SignInScreen from './session/SignInScreen'
import { isWaiting } from './storage/store'
import { t } from './strings'
import SyncProvider from './sync/SyncProvider'
import { Button, Loading, Notice, Screen, styles, Title } from './ui/kit'
import LanguageProvider, { useLanguage } from './ui/language'
import StatusBar from './ui/StatusBar'
import { clearRecordings } from './voice/recorder'

type Screens = { Round: undefined; Work: { id: string }; Report: { id: string }; Reports: undefined; Camera: { id: string; viewpointId: string }; SavedPhoto: { photoId: string }; SignInAgain: undefined; LogOut: undefined }
const Stack = createNativeStackNavigator<Screens>()
// atlasfield://works/<id>. The work screen shows only what is in the saved round.
export const linking: LinkingOptions<Screens> = { prefixes: ['atlasfield://'], config: { initialRouteName: 'Round', screens: { Round: 'round', Work: 'works/:id' } } }

export default function App() {
  // Everything here reads the phone, so a query never waits for a signal.
  const [cache] = useState(() => new QueryClient({ defaultOptions: { queries: { networkMode: 'always', retry: false, staleTime: Infinity } } }))
  useEffect(clearRecordings, [])
  return (
    <SafeAreaProvider>
      <SystemBar style="light" />
      <LanguageProvider><QueryClientProvider client={cache}><SessionProvider><Gate /></SessionProvider></QueryClientProvider></LanguageProvider>
    </SafeAreaProvider>
  )
}

function Gate() {
  useLanguage() // drawn again after a switch
  const { state, start } = useSessionState()
  if (state.status === 'ready') return <SignedIn />
  return (
    <View style={styles.fill}>
      <StatusBar waiting={null} />
      {!apiUrl ? <Screen><Title>{t.appName}</Title><Notice isProblem>{t.errors.noAddress}</Notice></Screen>
        : state.status === 'starting' ? <Loading />
          : state.status === 'failed' ? <Screen action={<Button title={t.retry} onPress={() => void start()} />}><Title>{t.appName}</Title><Notice isProblem>{describeError(state.error)}</Notice></Screen>
            : <SignInScreen />}
    </View>
  )
}

function SignedIn() {
  const { user } = useSession()
  const { data: reports } = useReports()
  const { switches } = useLanguage()
  return (
    <RoundUpdater><SyncProvider>
      <View style={styles.fill}>
        <StatusBar waiting={reports?.filter(isWaiting).length ?? null} />
        {/* A switch draws the screens again. Sending goes on, because it is outside. The switch is only on My round. */}
        <NavigationContainer key={switches} linking={linking} {...(switches > 0 && { initialState: { routes: [{ name: 'Round' }] } })}>
          <Stack.Navigator initialRouteName="Round" screenOptions={{ headerShown: false }}>
            <Stack.Screen name="Round">{({ navigation }) => <RoundScreen onOpen={(id) => navigation.navigate('Work', { id })} onReports={() => navigation.navigate('Reports')} onLogOut={() => navigation.navigate('LogOut')} onSignIn={() => navigation.navigate('SignInAgain')} />}</Stack.Screen>
            <Stack.Screen name="Work">{({ navigation, route }) => <WorkScreen workId={route.params.id} onReport={() => navigation.navigate('Report', { id: route.params.id })} onBack={() => navigation.popTo('Round')} />}</Stack.Screen>
            <Stack.Screen name="Report">{({ navigation, route }) => <ReportScreen workId={route.params.id} onCamera={(viewpointId) => navigation.navigate('Camera', { id: route.params.id, viewpointId })} onPhoto={(photoId) => navigation.navigate('SavedPhoto', { photoId })} onReports={() => navigation.replace('Reports')} onRound={() => navigation.popTo('Round')} onBack={navigation.goBack} />}</Stack.Screen>
            <Stack.Screen name="Reports">{({ navigation }) => <ReportsScreen onEdit={(id) => navigation.navigate('Report', { id })} onSignIn={() => navigation.navigate('SignInAgain')} onBack={navigation.goBack} />}</Stack.Screen>
            <Stack.Screen name="Camera">{({ navigation, route }) => <CameraScreen workId={route.params.id} viewpointId={route.params.viewpointId} onDone={navigation.goBack} />}</Stack.Screen>
            <Stack.Screen name="SavedPhoto">{({ navigation, route }) => <SavedPhotoScreen photoId={route.params.photoId} onBack={navigation.goBack} />}</Stack.Screen>
            <Stack.Screen name="SignInAgain">{({ navigation }) => <SignInScreen again={user.name ?? t.notRecorded} onDone={() => navigation.popTo('Round')} onBack={navigation.goBack} />}</Stack.Screen>
            <Stack.Screen name="LogOut">{({ navigation }) => <LogOutScreen onBack={navigation.goBack} />}</Stack.Screen>
          </Stack.Navigator>
        </NavigationContainer>
      </View>
    </SyncProvider></RoundUpdater>
  )
}
