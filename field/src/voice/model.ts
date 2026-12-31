import { z } from 'zod'

/** The boxes of the report that can take text from a voice note. */
export const VOICE_FIELDS = ['workDone', 'bottleneck', 'nextAction'] as const
export type VoiceField = (typeof VOICE_FIELDS)[number]
export const MOST_SECONDS = 60
/** The longest text of a report box. */
export const MOST_LETTERS = 1000

export const noteRecordSchema = z.object({
  clientNoteUuid: z.string(), workId: z.string(), field: z.enum(VOICE_FIELDS), language: z.literal('te-IN'), recordedAt: z.string(), seconds: z.number(),
  sha256: z.string(), mimeType: z.literal('audio/mp4'), appVersion: z.string().nullable(),
})
export type NoteRecord = z.infer<typeof noteRecordSchema>
/** What the server answers. "ready" always has a text. */
export const noteReplySchema = z.discriminatedUnion('state', [
  z.object({ id: z.string().min(1), state: z.literal('pending') }),
  z.object({ id: z.string().min(1), state: z.literal('ready'), text: z.string().trim().min(1) }),
  z.object({ id: z.string().min(1), state: z.literal('failed') }),
])
export type NoteReply = z.infer<typeof noteReplySchema>
/** waiting: only on this phone. sent: the server has it, but no text yet. */
export type NoteState = 'waiting' | 'sent' | 'ready' | 'failed'
/** `text` is the machine's text, or what the engineer has made of it so far. It is not in the report. */
export interface SavedNote extends NoteRecord { state: NoteState; serverId: string | null; text: string | null; problem: { kind: string; message: string | null } | null }

/** Adds to what is typed already, never replaces it. */
export const joinText = (typed: string, text: string) => (typed.trim() ? `${typed.trimEnd()}\n${text.trim()}` : text.trim())
