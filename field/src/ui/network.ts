import NetInfo, { useNetInfo } from '@react-native-community/netinfo'
import { apiUrl } from '../lib/env'

// "Online" means that OUR server answers, not only that a tower is near. Any answer counts, also an error.
// Without this setting the library would ask a Google address.
export function watchOurServer() {
  if (apiUrl) NetInfo.configure({ reachabilityUrl: `${apiUrl}/health`, reachabilityTest: () => Promise.resolve(true), reachabilityLongTimeout: 60_000, reachabilityShortTimeout: 5_000, reachabilityRequestTimeout: 15_000, reachabilityShouldRun: () => true })
}
/** false until it is known. */
export function useIsOnline(): boolean {
  const { isConnected, isInternetReachable } = useNetInfo()
  return isConnected === true && isInternetReachable === true
}
