import { useId, useState } from 'react'
import { z } from 'zod'
import { request } from '../api/client'
import { describeError } from '../api/errors'

export interface SentPhoto { id: string; fileName: string }
const MOST_BYTES = 15 * 1024 * 1024

/** Sends each photo as soon as it is chosen. The record then only names the photo IDs. */
export default function PhotoInput({ label, purpose, photos, onChange, onBusy }: { label: string; purpose: 'damage' | 'repair'; photos: readonly SentPhoto[]; onChange: (photos: SentPhoto[]) => void; onBusy: (isBusy: boolean) => void }) {
  const id = useId()
  const [sending, setSending] = useState<string | null>(null)
  const [problems, setProblems] = useState<string[]>([])

  async function send(files: File[]) {
    const [sent, failed]: [SentPhoto[], string[]] = [[...photos], []]
    onBusy(true)
    for (const file of files) {
      setSending(file.name)
      if (!file.type.startsWith('image/')) { failed.push(`${file.name} is not a photo.`); continue }
      if (file.size > MOST_BYTES) { failed.push(`${file.name} is larger than 15 MB.`); continue }
      const body = new FormData()
      body.set('file', file)
      body.set('purpose', purpose)
      try {
        const { id: photoId } = await request('/field/photos', { method: 'POST', body, schema: z.object({ id: z.string() }), timeoutMs: 120_000 })
        sent.push({ id: photoId, fileName: file.name })
      } catch (error) { failed.push(`${file.name} was not sent. ${describeError(error).title}.`) }
    }
    setSending(null)
    setProblems(failed)
    onChange(sent)
    onBusy(false)
  }

  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="font-medium">{label}</label>
      <input id={id} type="file" accept="image/*" multiple disabled={sending !== null} className="w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded file:border file:border-solid file:border-field file:bg-white file:px-3 file:font-medium" onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length > 0) void send(files) }} />
      {sending && <p role="status">Sending {sending}…</p>}
      {problems.length > 0 && <div role="alert" className="text-halted">{problems.map((problem) => <p key={problem}>{problem} Choose it again to retry.</p>)}</div>}
      {photos.length > 0 && (
        <ul aria-label="Photos sent">
          {photos.map((photo) => <li key={photo.id} className="flex flex-wrap items-center gap-2"><span className="min-w-0 break-all">{photo.fileName}</span><button type="button" className="btn" aria-label={`Remove ${photo.fileName}`} onClick={() => onChange(photos.filter((other) => other !== photo))}>Remove</button></li>)}
        </ul>
      )}
    </div>
  )
}
