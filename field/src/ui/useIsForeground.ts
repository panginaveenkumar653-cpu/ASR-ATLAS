import { useIsFocused } from '@react-navigation/native'
import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

/** The camera must stop when the app or the screen is not in front. */
export function useIsForeground(): boolean {
  const isFocused = useIsFocused()
  const [isActive, setIsActive] = useState(AppState.currentState !== 'background')
  useEffect(() => {
    const watcher = AppState.addEventListener('change', (state) => setIsActive(state === 'active'))
    return () => watcher.remove()
  }, [])
  return isFocused && isActive
}
