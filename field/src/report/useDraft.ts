import { useQueryClient } from '@tanstack/react-query'
import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession } from '../session/SessionProvider'
import { joinText, type VoiceField } from '../voice/model'
import { emptyForm, type Draft, type Form } from './form'

/** Opens the draft of a work and writes it to the phone after every change. */
export function useDraft(workId: string) {
  const { user, store } = useSession()
  const cache = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [saveError, setSaveError] = useState<unknown>(null)
  const latest = useRef<Draft | null>(null)
  const saving = useRef<Promise<void> | null>(null)
  const isDirty = useRef(false)

  const load = useCallback(() => {
    setError(null)
    store.openDraft(workId, randomUUID(), emptyForm, new Date().toISOString()).then((found) => {
      latest.current = found
      setDraft(found)
      void cache.invalidateQueries({ queryKey: [user.id, 'drafts'] })
    }, setError)
  }, [cache, store, user.id, workId])
  useEffect(load, [load])

  /** One write at a time, always of the newest text. Resolves when the newest text is on the phone, or could not be. */
  const save = useCallback((): Promise<void> => {
    isDirty.current = true
    saving.current ??= (async () => {
      while (isDirty.current && latest.current) {
        isDirty.current = false
        try { await store.saveDraft(latest.current.clientReportUuid, latest.current.form); setSaveError(null) } catch (problem) { setSaveError(problem) }
      }
    })().finally(() => { saving.current = null })
    return saving.current
  }, [store])
  const change = useCallback((part: Partial<Form>) => {
    if (!latest.current) return
    latest.current = { ...latest.current, form: { ...latest.current.form, ...part } }
    setDraft(latest.current)
    void save()
  }, [save])
  /** Resolves when the confirmed text is in the draft on the phone. */
  const joinNote = useCallback(async (noteId: string, field: VoiceField, text: string) => {
    const now = latest.current
    if (!now) return
    await store.confirmNote(noteId, now.clientReportUuid, { ...now.form, [field]: joinText(now.form[field], text) })
    change({ [field]: joinText(latest.current?.form[field] ?? '', text) }) // also with what was typed in that moment
  }, [change, store])
  return { draft, error, saveError, load, change, save, joinNote }
}
