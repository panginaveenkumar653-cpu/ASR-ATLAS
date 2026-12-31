import * as Location from 'expo-location'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking } from 'react-native'
import type { Spot } from '../lib/geometry'

export type Here = { state: 'finding' | 'off'; spot: null } | { state: 'on'; spot: Spot }
const toSpot = ({ coords }: Location.LocationObject): Here => ({ state: 'on', spot: { latitude: coords.latitude, longitude: coords.longitude } })
const WAIT_MS = 30_000

/** Where the phone is, only while the app is open. It is used on the phone and is not sent from here. */
export function useHere(): { here: Here; checkAgain: () => void } {
  const [here, setHere] = useState<Here>({ state: 'finding', spot: null })
  const find = useCallback(async (mayAsk: boolean) => {
    const off = () => setHere({ state: 'off', spot: null })
    try {
      let permission = await Location.getForegroundPermissionsAsync()
      if (!permission.granted && mayAsk) {
        if (permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync()
        else await Linking.openSettings()
      }
      if (!permission.granted || !(await Location.hasServicesEnabledAsync())) { off(); return }
      const recent = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })
      if (recent) setHere(toSpot(recent))
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS) })
      const exact = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), late]).finally(() => clearTimeout(timer))
      if (exact) setHere(toSpot(exact))
      else if (!recent) off()
    } catch { off() }
  }, [])
  useEffect(() => {
    void find(true)
    const watcher = AppState.addEventListener('change', (state) => { if (state === 'active') void find(false) }) // location may have been switched on or off
    return () => watcher.remove()
  }, [find])
  return { here, checkAgain: () => void find(true) }
}
