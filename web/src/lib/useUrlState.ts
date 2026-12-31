import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router'

/**
 * useSearchParams, but a change shows at once. The router needs a moment to change the address, and on a slow
 * computer a pressed box or button would flip back during that moment.
 */
export function useUrlState(): [URLSearchParams, (next: URLSearchParams, options?: { replace?: boolean }) => void] {
  const [address, setAddress] = useSearchParams()
  const [state, setState] = useState({ address, shown: address })
  if (state.address.toString() !== address.toString()) setState({ address, shown: address }) // the address changed: it decides, also after Back
  const change = useCallback((next: URLSearchParams, { replace = false } = {}) => {
    setState((now) => ({ ...now, shown: next }))
    setAddress(next, { replace })
  }, [setAddress])
  return [state.shown, change]
}
