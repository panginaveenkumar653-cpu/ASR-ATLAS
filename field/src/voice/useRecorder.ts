import { useQuery, useQueryClient } from '@tanstack/react-query'
import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application'
import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useRef, useState } from 'react'
import { sha256 } from '../capture/shoot'
import { useSession } from '../session/SessionProvider'
import { useSync } from '../sync/SyncProvider'
import { useIsForeground } from '../ui/useIsForeground'
import { MOST_SECONDS, type VoiceField } from './model'
import { startRecording, type Recording } from './recorder'

export function useNotes() {
  const { user, store } = useSession()
  return useQuery({ queryKey: [user.id, 'notes'], queryFn: () => store.listNotes() })
}

export interface Recorder { now: { field: VoiceField; seconds: number } | null; problem: { field: VoiceField; error: unknown } | null; start: (field: VoiceField) => Promise<void>; finish: () => Promise<void> }
/** Thrown when the engineer or Android refuses the microphone. */
export class NoMicrophone extends Error {}

/** One recording at a time. It ends and is saved after a minute, and when the screen or the app is left. */
export function useRecorder(workId: string): Recorder {
  const { user, store } = useSession()
  const cache = useQueryClient()
  const { syncNow } = useSync()
  const isForeground = useIsForeground()
  const [now, setNow] = useState<Recorder['now']>(null)
  const [problem, setProblem] = useState<Recorder['problem']>(null)
  const current = useRef<{ field: VoiceField; recording: Recording; startedAt: number } | null>(null)
  const isStarting = useRef(false)
  const isHere = useRef(true)

  const finish = useCallback(async () => {
    const mine = current.current
    if (!mine) return
    current.current = null
    setNow(null)
    const seconds = Math.min(MOST_SECONDS, Math.max(1, Math.round((Date.now() - mine.startedAt) / 1000)))
    try {
      const bytes = await mine.recording.stop()
      await store.addNote({
        clientNoteUuid: randomUUID(), workId, field: mine.field, language: 'te-IN', recordedAt: new Date(mine.startedAt).toISOString(), seconds,
        sha256: await sha256(bytes), mimeType: 'audio/mp4', appVersion: nativeApplicationVersion && `${nativeApplicationVersion} (${nativeBuildVersion ?? '?'})`,
      }, bytes)
      await cache.invalidateQueries({ queryKey: [user.id, 'notes'] })
      syncNow()
    } catch (error) { setProblem({ field: mine.field, error }) }
  }, [cache, store, syncNow, user.id, workId])

  const start = useCallback(async (field: VoiceField) => {
    if (current.current || isStarting.current) return
    isStarting.current = true
    setProblem(null)
    try {
      const recording = await startRecording()
      if (!recording) throw new NoMicrophone()
      if (!isHere.current) { await recording.stop().catch(() => {}); return }
      current.current = { field, recording, startedAt: Date.now() }
      setNow({ field, seconds: 0 })
    } catch (error) { setProblem({ field, error }) } finally { isStarting.current = false }
  }, [])

  const isRecording = now !== null
  useEffect(() => {
    if (!isRecording) return
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - (current.current?.startedAt ?? Date.now())) / 1000)
      if (seconds >= MOST_SECONDS) void finish()
      else setNow((before) => before && { ...before, seconds })
    }, 500)
    return () => clearInterval(timer)
  }, [isRecording, finish])
  useEffect(() => { if (!isForeground) void finish() }, [isForeground, finish])
  const last = useRef(finish)
  useEffect(() => { last.current = finish }, [finish])
  useEffect(() => { isHere.current = true; return () => { isHere.current = false; void last.current() } }, [])
  return { now, problem, start, finish }
}
