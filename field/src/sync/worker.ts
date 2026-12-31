import type { Client } from '../api/client'
import { AppError, isKind, type ErrorKind } from '../api/errors'
import type { Problem, Store } from '../storage/store'

const FIRST_MS = 30_000
const LONGEST_MS = 30 * 60_000
/** 30 seconds, then twice as long each time, up to half an hour. A little uneven, so that phones do not all come back at once. */
export const delayMs = (attempts: number, uneven = Math.random()) => Math.min(FIRST_MS * 2 ** Math.max(0, attempts - 1), LONGEST_MS) * (0.8 + 0.4 * uneven)

/** The server read the report and refuses it. Sending the same again cannot help. */
const REFUSED: readonly ErrorKind[] = ['forbidden', 'notFound', 'invalid', 'conflict']

export interface Sync {
  /** Sends what is waiting. `isAsked`: now, without waiting for the next try. */
  run: (isAsked?: boolean) => Promise<void>
  stop: () => void
}

/**
 * The only code that sends reports. There is one per open database.
 * Lock 1: while it runs, every other call gets the same run. Lock 2: a report is claimed in the database before it is sent.
 * Nothing counts as sent until a readable answer with an ID has come. Everything else means "unknown" and is sent again
 * with the same UUIDs, for which the server returns the record that it already has.
 */
export function createSync({ store, getClient, onChange, onSent, now = Date.now }: { store: Store; getClient: () => Client; onChange: () => void; onSent: () => void; now?: () => number }): Sync {
  let running: Promise<void> | null = null
  let isWanted = false
  let isStopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let noteTries = 0
  let nextNoteAt: number | null = null

  function run(isAsked = true): Promise<void> {
    if (isStopped) return Promise.resolve()
    if (running) { isWanted ||= isAsked; return running }
    clearTimeout(timer)
    let isPaused = false
    if (isAsked) noteTries = 0
    running = drain(isAsked).then((paused) => { isPaused = paused }, () => {}).then(async () => {
      if (!isPaused && !isStopped) isPaused = await sendNotes().catch(() => false)
      running = null
      if (isStopped) return
      onChange()
      const times = isPaused ? [] : [await store.nextTryAt().catch(() => null), nextNoteAt].filter((at) => at !== null)
      const next = times.length > 0 ? Math.min(...times) : null
      if (next !== null && !running && !isStopped) timer = setTimeout(() => void run(false), Math.max(1_000, next - now()))
    })
    return running
  }

  /** true: signing in is needed before anything can be sent. */
  async function drain(isAsked: boolean): Promise<boolean> {
    // Nothing else sends, so what still says "Sending" was cut off: the app was closed, or the phone was full.
    await store.resetSending()
    const tried = new Set<string>()
    let hasSent = false
    try {
      for (;;) {
        isWanted = false
        const id = (await store.readyToSend(isAsked ? Infinity : now())).find((one) => !tried.has(one))
        if (!id || isStopped) { if (isWanted && !isStopped) { isAsked = true; continue } return false }
        tried.add(id)
        if (!(await store.claim(id))) continue
        onChange()
        try {
          await sendOne(id)
          hasSent = true
        } catch (error) {
          if (isStopped) return false
          if (isKind(error, 'signedOut')) { await store.release(id); return true }
          const problem: Problem = error instanceof AppError ? { kind: error.kind, message: error.reason } : { kind: 'unknown', message: null }
          if (error instanceof AppError && REFUSED.includes(error.kind)) await store.fail(id, problem)
          else {
            const attempts = await store.attempts(id) + 1
            await store.retryLater(id, attempts, now() + delayMs(attempts), problem)
            if (isKind(error, 'unreachable')) return false // the others would not get through either
          }
        }
        onChange()
      }
    } finally {
      if (hasSent && !isStopped) onSent()
    }
  }

  /** Voice notes come after the reports, so they never hold one up. true: signing in is needed first. */
  async function sendNotes(): Promise<boolean> {
    nextNoteAt = null
    const open = (await store.listNotes()).filter(({ state }) => state === 'waiting' || state === 'sent')
    let isOpen = false
    for (const { state, serverId, text: _text, problem: _problem, ...record } of open) {
      if (isStopped) return false
      const id = record.clientNoteUuid
      try {
        const client = getClient()
        let reply
        if (state === 'sent' && serverId) reply = await client.getNote(serverId)
        else {
          const bytes = await store.getNoteFile(id)
          if (!bytes?.length) continue // deleted a moment ago
          reply = await client.sendNote(record, bytes)
        }
        await store.noteAnswered(id, reply)
        isOpen ||= reply.state === 'pending'
      } catch (error) {
        if (isStopped) return false
        if (isKind(error, 'signedOut')) return true
        const problem: Problem = error instanceof AppError ? { kind: error.kind, message: error.reason } : { kind: 'unknown', message: null }
        // 404: this server has no speech service yet. The note waits, it is not refused.
        const isRefused = error instanceof AppError && error.kind !== 'notFound' && REFUSED.includes(error.kind)
        await store.noteProblem(id, problem, isRefused)
        isOpen ||= !isRefused
        if (isKind(error, 'unreachable')) break
      }
      onChange()
    }
    if (isOpen) { noteTries += 1; nextNoteAt = now() + delayMs(noteTries) }
    return false
  }

  async function sendOne(id: string) {
    const client = getClient()
    // Photos first. One that the server has confirmed is not sent again.
    for (const photo of await store.photosToSend(id)) {
      const bytes = await store.getPhotoFile(photo.clientPhotoUuid)
      if (!bytes?.length) throw new AppError('locked')
      await store.confirmPhoto(photo.clientPhotoUuid, await client.sendPhoto(photo, bytes))
    }
    await store.confirmReport(id, await client.sendReport(await store.getPayload(id)), new Date(now()).toISOString())
  }

  return { run, stop: () => { isStopped = true; clearTimeout(timer) } }
}
