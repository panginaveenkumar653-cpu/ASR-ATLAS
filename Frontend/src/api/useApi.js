import { useCallback, useEffect, useState } from 'react'
import { apiGet } from './client.js'

// Loads one address. Results are stored with their request key, so data from
// an earlier page or tab can never appear under a new heading.
//   reload():  start again and show "Loading"
//   refresh(): fetch again but keep the page, so typed text is not lost
export function useApi(path, check) {
  const [turn, setTurn] = useState({ number: 0, quiet: false })
  const [result, setResult] = useState({ key: null })
  const key = `${turn.number}:${path}`

  useEffect(() => {
    if (!path) return undefined // nothing to load yet
    const controller = new AbortController()
    const finish = (outcome) => {
      if (controller.signal.aborted) return
      setResult((old) => {
        // A quiet refresh that fails keeps the old data and says so. A refusal never does.
        const keepOld = turn.quiet && old.path === path && old.status === 'ready' &&
          outcome.status === 'error' && outcome.error.kind !== 'refused'
        return keepOld ? { ...old, key, refreshFailed: true } : { key, path, ...outcome }
      })
    }
    apiGet(path, { signal: controller.signal, check }).then(
      (data) => finish({ status: 'ready', data }),
      (error) => finish({ status: 'error', error }),
    )
    return () => controller.abort()
  }, [key, path, check, turn.quiet])

  const reload = useCallback(() => setTurn(({ number }) => ({ number: number + 1, quiet: false })), [])
  const refresh = useCallback(() => setTurn(({ number }) => ({ number: number + 1, quiet: true })), [])
  const usable = result.key === key || (turn.quiet && result.path === path)
  const current = usable ? result : { status: 'loading' }
  // Refused: hand over to the ErrorBoundary, which replaces the whole page. No part of it stays visible.
  if (current.error?.kind === 'refused') throw current.error
  return { ...current, refreshing: usable && result.key !== key, reload, refresh }
}
