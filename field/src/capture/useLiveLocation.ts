import * as Location from 'expo-location'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Linking } from 'react-native'
import { createFreshFix } from './freshFix'
import type { Compass, Fix } from './model'

export type Live = { state: 'starting' | 'denied' | 'off' | 'searching'; fix: null; isApproximate: boolean } | { state: 'on'; fix: Fix; isApproximate: boolean }
const WAIT_MS = 30_000
const STALE_MS = 10_000

/** Location and compass, only while the camera screen is open. */
export function useLiveLocation() {
  const [live, setLive] = useState<Live>({ state: 'starting', fix: null, isApproximate: false })
  const [fresh] = useState(() => createFreshFix())
  const compass = useRef<Compass | null>(null)
  const watch = useRef<{ stop: () => void; lastAt: number } | null>(null)
  const turn = useRef(0) // a newer start, or leaving the screen, cancels an older one

  const start = useCallback(async (mayAsk: boolean) => {
    const mine = turn.current += 1
    const isOld = () => mine !== turn.current
    watch.current?.stop()
    watch.current = null
    const show = (state: Exclude<Live['state'], 'on'>, isApproximate = false) => { if (!isOld()) setLive({ state, fix: null, isApproximate }) }
    try {
      let permission = await Location.getForegroundPermissionsAsync()
      const isCoarse = () => permission.android?.accuracy === 'coarse'
      if (mayAsk && (!permission.granted || isCoarse())) {
        if (permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync()
        else await Linking.openSettings()
      }
      if (!permission.granted) { show('denied'); fresh.stop(); return }
      if (!(await Location.hasServicesEnabledAsync())) { show('off'); fresh.stop(); return }
      if (isOld()) return
      show('searching', isCoarse())
      const stops: { remove: () => void }[] = []
      const mineWatch = { stop: () => stops.forEach((item) => item.remove()), lastAt: Date.now() }
      const keep = (item: { remove: () => void }) => { if (isOld()) item.remove(); else stops.push(item) }
      watch.current = mineWatch
      keep(await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1_000, distanceInterval: 0, mayShowUserSettingsDialog: false }, ({ coords, timestamp, mocked }) => {
        if (isOld()) return
        const fix: Fix = { latitude: coords.latitude, longitude: coords.longitude, accuracyMetres: coords.accuracy, fixedAt: new Date(timestamp).toISOString(), isMock: mocked ?? null }
        mineWatch.lastAt = Date.now()
        fresh.receive(fix)
        setLive({ state: 'on', fix, isApproximate: isCoarse() })
      }))
      // Not every phone has a compass. Without one the photo is still good.
      await Location.watchHeadingAsync(({ magHeading, trueHeading, accuracy }) => {
        if (!isOld()) compass.current = { magneticDegrees: magHeading, trueDegrees: trueHeading >= 0 ? trueHeading : null, calibration: accuracy }
      }).then(keep, () => {})
    } catch { show('searching') }
  }, [fresh])

  useEffect(() => {
    void start(true)
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') void start(false) })
    // GPS can be switched off or on from the top of the screen, without leaving the app.
    const timer = setInterval(() => {
      const now = watch.current
      if (now && Date.now() - now.lastAt < STALE_MS) return
      void Location.hasServicesEnabledAsync().then((isOn) => {
        if (now !== watch.current) return
        if (now && isOn) setLive((old) => (old.state === 'on' ? { state: 'searching', fix: null, isApproximate: old.isApproximate } : old))
        else if (now || isOn) void start(false)
      }, () => {})
    }, 3_000)
    return () => { turn.current += 1; app.remove(); clearInterval(timer); watch.current?.stop(); watch.current = null; fresh.stop() }
  }, [start, fresh])

  return {
    live, compass,
    restart: () => void start(true),
    /** A fix made after this call. null at once if location is denied or off. */
    freshFix: () => (watch.current ? fresh.next(WAIT_MS) : Promise.resolve(null)),
  }
}
export const openLocationSettings = () => void Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => Linking.openSettings())
