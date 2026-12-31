import type { Fix } from './model'

const CLOCK_MS = 5_000

/**
 * Android may hand out a saved location first. A fix counts as fresh only if it arrives after it was asked for AND
 * its satellite time is newer than every fix seen before. The very first one has nothing to compare with, so its time must be now.
 */
export function createFreshFix(now: () => number = Date.now) {
  let newest: number | null = null
  let waiting: ((fix: Fix | null) => void) | null = null
  const finish = (fix: Fix | null) => { const tell = waiting; waiting = null; tell?.(fix) }
  return {
    receive(fix: Fix) {
      const time = Date.parse(fix.fixedAt)
      const isFresh = newest === null ? Math.abs(now() - time) < CLOCK_MS : time > newest
      newest = Math.max(newest ?? time, time)
      if (isFresh) finish(fix)
    },
    /** null: none came in time. */
    next(waitMs: number): Promise<Fix | null> {
      finish(null)
      return new Promise((resolve) => {
        const timer = setTimeout(() => finish(null), waitMs)
        waiting = (fix) => { clearTimeout(timer); resolve(fix) }
      })
    },
    stop: () => finish(null),
  }
}
