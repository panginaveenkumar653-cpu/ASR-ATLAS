// What the phone keeps, inside the encrypted database of one user.
import { z } from 'zod'
import { AppError } from '../api/errors'
import { limitsSchema, photoRecordSchema, type Limits, type PhotoRecord } from '../capture/model'
import { formSchema, payloadSchema, type Draft, type Form, type ReportPayload } from '../report/form'
import { workSchema, type Work } from '../round/model'
import { noteRecordSchema, type NoteRecord, type NoteReply, type NoteState, type SavedNote } from '../voice/model'

type Value = string | number | null | Uint8Array
/** The part of an expo-sqlite database that is used here. */
export interface Db {
  execAsync: (sql: string) => Promise<void>
  runAsync: (sql: string, params: Value[]) => Promise<{ changes: number | bigint }>
  getFirstAsync: <T>(sql: string, params: Value[]) => Promise<T | null>
  getAllAsync: <T>(sql: string, params: Value[]) => Promise<T[]>
  closeAsync: () => Promise<void>
}
const problemSchema = z.object({ kind: z.string(), message: z.string().nullable() })
export type Problem = z.infer<typeof problemSchema>
const reviewSchema = z.object({ state: z.enum(['Accepted', 'Returned']), reason: z.string().nullable(), deadline: z.string().nullable() })
/** sent = "Reported, awaiting review". Accepted and Returned come from the server with the round. */
export type ReportState = 'pending' | 'sending' | 'failed' | 'sent' | 'Accepted' | 'Returned'
export interface SavedReport { id: string; workId: string; payload: ReportPayload; createdAt: string; serverId: string | null; sentAt: string | null; state: ReportState; problem: Problem | null; nextTryAt: number | null; review: z.infer<typeof reviewSchema> | null }
/** Not confirmed by the server yet. */
export const isWaiting = ({ state }: SavedReport) => state === 'pending' || state === 'sending' || state === 'failed'
/** `reportId` is null until the photo belongs to a saved report. */
export type TakenPhoto = PhotoRecord & { reportId: string | null }
export interface SavedRound { works: Work[]; savedAt: string | null; missingPhotos: number }
export type Store = Awaited<ReturnType<typeof createStore>>

export async function createStore(db: Db) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;') // a saved report survives an empty battery
  const { user_version: version = 0 } = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []) ?? {}
  // A later version adds its own step here. No step may drop reports, drafts or taken_photos.
  if (version < 1) {
    await db.execAsync(`
      BEGIN IMMEDIATE;
      CREATE TABLE works (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE photos (id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
      CREATE TABLE meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE reports (id TEXT PRIMARY KEY, work_id TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL);
      PRAGMA user_version = 1;
      COMMIT;
    `)
  }
  if (version < 2) {
    // A photo and its record are one row, so there is never one without the other. The same file cannot be kept twice.
    await db.execAsync(`
      BEGIN IMMEDIATE;
      CREATE TABLE taken_photos (id TEXT PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE, record TEXT NOT NULL, bytes BLOB NOT NULL, taken_at TEXT NOT NULL);
      PRAGMA user_version = 2;
      COMMIT;
    `)
  }
  if (version < 3) {
    await db.execAsync(`
      BEGIN IMMEDIATE;
      CREATE TABLE drafts (id TEXT PRIMARY KEY, work_id TEXT NOT NULL UNIQUE, form TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE queue (report_id TEXT PRIMARY KEY, state TEXT NOT NULL, attempts INTEGER NOT NULL, next_at INTEGER NOT NULL, problem TEXT);
      ALTER TABLE reports ADD COLUMN form TEXT;
      ALTER TABLE reports ADD COLUMN server_id TEXT;
      ALTER TABLE reports ADD COLUMN sent_at TEXT;
      ALTER TABLE reports ADD COLUMN review TEXT;
      ALTER TABLE taken_photos ADD COLUMN report_id TEXT;
      ALTER TABLE taken_photos ADD COLUMN server_id TEXT;
      PRAGMA user_version = 3;
      COMMIT;
    `)
  }

  if (version < 4) {
    await db.execAsync(`
      BEGIN IMMEDIATE;
      CREATE TABLE voice_notes (id TEXT PRIMARY KEY, record TEXT NOT NULL, bytes BLOB NOT NULL, state TEXT NOT NULL, server_id TEXT, text TEXT, problem TEXT);
      PRAGMA user_version = 4;
      COMMIT;
    `)
  }

  // All writes wait for each other, because one connection can hold only one transaction.
  let last: Promise<unknown> = Promise.resolve()
  function write<T>(job: () => Promise<T>): Promise<T> {
    const next = last.then(job, job).catch((error: unknown) => { throw /disk is full|SQLITE_FULL/i.test(String(error)) ? new AppError('storageFull') : error })
    last = next.catch(() => {})
    return next
  }
  const together = (job: () => Promise<void>) => write(async () => {
    await db.execAsync('BEGIN IMMEDIATE')
    try { await job(); await db.execAsync('COMMIT') } catch (error) { await db.execAsync('ROLLBACK').catch(() => {}); throw error }
  })
  const wantedPhotos = (works: readonly Work[]) => [...new Set(works.flatMap(({ viewpoints }) => viewpoints.flatMap(({ lastPhoto }) => (lastPhoto ? [lastPhoto.id] : []))))]
  const heldPhotos = async () => new Set((await db.getAllAsync<{ id: string }>('SELECT id FROM photos', [])).map(({ id }) => id))
  const readWorks = async () => (await db.getAllAsync<{ data: string }>('SELECT data FROM works', [])).map(({ data }) => workSchema.parse(JSON.parse(data)))

  return {
    /** Replaces the whole round in one step: a work that is no longer assigned goes, and half a round is never kept. Reports are not touched. */
    saveRound: (works: readonly Work[], savedAt: string) => together(async () => {
      await db.runAsync('DELETE FROM works', [])
      for (const work of works) await db.runAsync('INSERT INTO works (id, data) VALUES (?, ?)', [work.id, JSON.stringify(work)])
      const wanted = new Set(wantedPhotos(works))
      for (const id of await heldPhotos()) if (!wanted.has(id)) await db.runAsync('DELETE FROM photos WHERE id = ?', [id])
      await db.runAsync("INSERT OR REPLACE INTO meta (name, value) VALUES ('savedAt', ?)", [savedAt])
      // What the reviewer decided about reports that were sent from this phone.
      const decide = (serverId: string, review: SavedReport['review']) => db.runAsync('UPDATE reports SET review = ? WHERE server_id = ?', [JSON.stringify(review), serverId])
      for (const { returned, lastAccepted } of works) {
        if (returned) await decide(returned.reportId, { state: 'Returned', reason: returned.reason, deadline: returned.deadline })
        if (lastAccepted) await decide(lastAccepted.reportId, { state: 'Accepted', reason: null, deadline: null })
      }
    }),
    async getRound(): Promise<SavedRound> {
      const works = await readWorks()
      const saved = await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE name = 'savedAt'", [])
      const held = await heldPhotos()
      return { works, savedAt: saved?.value ?? null, missingPhotos: wantedPhotos(works).filter((id) => !held.has(id)).length }
    },
    async missingPhotoIds(): Promise<string[]> {
      const held = await heldPhotos()
      return wantedPhotos(await readWorks()).filter((id) => !held.has(id))
    },
    savePhoto: (id: string, bytes: Uint8Array) => write(() => db.runAsync('INSERT OR REPLACE INTO photos (id, bytes) VALUES (?, ?)', [id, bytes])),
    getPhoto: async (id: string) => (await db.getFirstAsync<{ bytes: Uint8Array }>('SELECT bytes FROM photos WHERE id = ?', [id]))?.bytes ?? null,

    // ---- Drafts

    /** The draft of this work, or a new one with `newId`. That UUID stays the UUID of the report, whatever happens. */
    openDraft: (workId: string, newId: string, form: Form, createdAt: string) => write(async (): Promise<Draft> => {
      await db.runAsync('INSERT INTO drafts (id, work_id, form, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (work_id) DO NOTHING', [newId, workId, JSON.stringify(form), createdAt])
      const row = await db.getFirstAsync<{ id: string; form: string }>('SELECT id, form FROM drafts WHERE work_id = ?', [workId])
      if (!row) throw new AppError('locked')
      return { clientReportUuid: row.id, workId, form: formSchema.parse(JSON.parse(row.form)) }
    }),
    saveDraft: (id: string, form: Form) => write(() => db.runAsync('UPDATE drafts SET form = ? WHERE id = ?', [JSON.stringify(form), id])),
    draftWorkIds: async () => (await db.getAllAsync<{ work_id: string }>('SELECT work_id FROM drafts', [])).map(({ work_id: workId }) => workId),

    // ---- Reports

    /**
     * The report, its photos and its place in the queue, in ONE transaction. If any part fails, nothing is changed and the
     * draft is still there. Saving the same report again changes nothing.
     */
    saveReport: (payload: ReportPayload, form: Form) => together(async () => {
      const { clientReportUuid: id, workId, savedAt, clientPhotoUuids } = payload
      if (await db.getFirstAsync('SELECT id FROM reports WHERE id = ?', [id])) return
      await db.runAsync('INSERT INTO reports (id, work_id, payload, created_at, form) VALUES (?, ?, ?, ?, ?)', [id, workId, JSON.stringify(payload), savedAt, JSON.stringify(form)])
      for (const photoId of clientPhotoUuids) {
        const { changes } = await db.runAsync('UPDATE taken_photos SET report_id = ? WHERE id = ? AND report_id IS NULL', [id, photoId])
        if (Number(changes) !== 1) throw new AppError('conflict') // it belongs to another report already
      }
      await db.runAsync("INSERT INTO queue (report_id, state, attempts, next_at) VALUES (?, 'pending', 0, 0)", [id])
      await db.runAsync('DELETE FROM drafts WHERE id = ?', [id])
    }),
    /** Newest first. */
    async listReports(): Promise<SavedReport[]> {
      const rows = await db.getAllAsync<{ id: string; work_id: string; payload: string; created_at: string; server_id: string | null; sent_at: string | null; review: string | null; state: 'pending' | 'sending' | 'failed' | null; problem: string | null; next_at: number | null }>(
        'SELECT reports.*, queue.state, queue.problem, queue.next_at FROM reports LEFT JOIN queue ON queue.report_id = reports.id ORDER BY reports.rowid DESC', [])
      return rows.map((row) => {
        const review = row.review === null ? null : reviewSchema.parse(JSON.parse(row.review))
        return {
          id: row.id, workId: row.work_id, payload: payloadSchema.parse(JSON.parse(row.payload)), createdAt: row.created_at, serverId: row.server_id, sentAt: row.sent_at, review,
          state: row.state ?? review?.state ?? 'sent', problem: row.problem === null ? null : problemSchema.parse(JSON.parse(row.problem)), nextTryAt: row.next_at,
        }
      })
    },
    /** For a report that the server refused, so it exists only here: back to a draft with the same UUID, its photos and its answers. */
    reopenReport: (id: string) => together(async () => {
      const row = await db.getFirstAsync<{ work_id: string; form: string; created_at: string }>("SELECT work_id, form, created_at FROM reports JOIN queue ON queue.report_id = reports.id WHERE id = ? AND state = 'failed'", [id])
      if (!row || await db.getFirstAsync('SELECT id FROM drafts WHERE work_id = ?', [row.work_id])) throw new AppError('conflict')
      await db.runAsync('INSERT INTO drafts (id, work_id, form, created_at) VALUES (?, ?, ?, ?)', [id, row.work_id, row.form, row.created_at])
      await db.runAsync('UPDATE taken_photos SET report_id = NULL WHERE report_id = ?', [id])
      await db.runAsync('DELETE FROM queue WHERE report_id = ?', [id])
      await db.runAsync('DELETE FROM reports WHERE id = ?', [id])
    }),

    // ---- The queue. Only src/sync/worker.ts uses these.

    resetSending: () => write(() => db.runAsync("UPDATE queue SET state = 'pending' WHERE state = 'sending'", [])),
    /** Oldest first. */
    readyToSend: async (at: number) => (await db.getAllAsync<{ report_id: string }>("SELECT report_id FROM queue WHERE state = 'pending' AND next_at <= ? ORDER BY rowid", [Math.min(at, Number.MAX_SAFE_INTEGER)])).map(({ report_id: id }) => id),
    /** true for one caller only. */
    claim: async (id: string) => Number((await write(() => db.runAsync("UPDATE queue SET state = 'sending' WHERE report_id = ? AND state = 'pending'", [id]))).changes) === 1,
    release: (id: string) => write(() => db.runAsync("UPDATE queue SET state = 'pending' WHERE report_id = ?", [id])),
    attempts: async (id: string) => (await db.getFirstAsync<{ attempts: number }>('SELECT attempts FROM queue WHERE report_id = ?', [id]))?.attempts ?? 0,
    retryLater: (id: string, attempts: number, nextAt: number, problem: Problem) => write(() => db.runAsync("UPDATE queue SET state = 'pending', attempts = ?, next_at = ?, problem = ? WHERE report_id = ?", [attempts, Math.round(nextAt), JSON.stringify(problem), id])),
    fail: (id: string, problem: Problem) => write(() => db.runAsync("UPDATE queue SET state = 'failed', problem = ? WHERE report_id = ?", [JSON.stringify(problem), id])),
    tryAgain: (id: string) => write(() => db.runAsync("UPDATE queue SET state = 'pending', attempts = 0, next_at = 0, problem = NULL WHERE report_id = ? AND state = 'failed'", [id])),
    nextTryAt: async () => (await db.getFirstAsync<{ at: number | null }>("SELECT min(next_at) AS at FROM queue WHERE state = 'pending'", []))?.at ?? null,
    async getPayload(id: string): Promise<ReportPayload> {
      const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM reports WHERE id = ?', [id])
      return payloadSchema.parse(JSON.parse(row?.payload ?? 'null'))
    },
    photosToSend: async (reportId: string): Promise<PhotoRecord[]> => (await db.getAllAsync<{ record: string }>('SELECT record FROM taken_photos WHERE report_id = ? AND server_id IS NULL ORDER BY rowid', [reportId])).map(({ record }) => photoRecordSchema.parse(JSON.parse(record))),
    confirmPhoto: (id: string, serverId: string) => write(() => db.runAsync('UPDATE taken_photos SET server_id = ? WHERE id = ?', [serverId, id])),
    /** The server has the report and all its photos. Only now the picture files leave the phone; their records and check codes stay. */
    confirmReport: (id: string, serverId: string, sentAt: string) => together(async () => {
      await db.runAsync('UPDATE reports SET server_id = ?, sent_at = ? WHERE id = ?', [serverId, sentAt, id])
      await db.runAsync('DELETE FROM queue WHERE report_id = ?', [id])
      await db.runAsync('UPDATE taken_photos SET bytes = zeroblob(0) WHERE report_id = ? AND server_id IS NOT NULL', [id])
    }),
    saveLimits: (limits: Limits) => write(() => db.runAsync("INSERT OR REPLACE INTO meta (name, value) VALUES ('limits', ?)", [JSON.stringify(limits)])),
    async getLimits(): Promise<Limits | null> {
      const saved = await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE name = 'limits'", [])
      return saved && limitsSchema.parse(JSON.parse(saved.value))
    },

    /** Resolves only when the photo is on the phone. No function changes its record. */
    addPhoto: (record: PhotoRecord, bytes: Uint8Array) => write(async () => {
      if (await db.getFirstAsync('SELECT id FROM taken_photos WHERE sha256 = ?', [record.sha256])) throw new AppError('duplicate')
      await db.runAsync('INSERT INTO taken_photos (id, sha256, record, bytes, taken_at) VALUES (?, ?, ?, ?, ?)', [record.clientPhotoUuid, record.sha256, JSON.stringify(record), bytes, record.takenAt])
    }),
    /** In the order in which they were saved, also if the clock of the phone was changed. */
    listPhotos: async (): Promise<TakenPhoto[]> => (await db.getAllAsync<{ record: string; report_id: string | null }>('SELECT record, report_id FROM taken_photos ORDER BY rowid', [])).map((row) => ({ ...photoRecordSchema.parse(JSON.parse(row.record)), reportId: row.report_id })),
    /** Empty once the server has it. */
    getPhotoFile: async (id: string) => (await db.getFirstAsync<{ bytes: Uint8Array }>('SELECT bytes FROM taken_photos WHERE id = ?', [id]))?.bytes ?? null,
    // ---- Voice notes. They belong to the work until the engineer confirms the text or deletes them.

    addNote: (record: NoteRecord, bytes: Uint8Array) => write(() => db.runAsync("INSERT INTO voice_notes (id, record, bytes, state) VALUES (?, ?, ?, 'waiting')", [record.clientNoteUuid, JSON.stringify(record), bytes])),
    listNotes: async (): Promise<SavedNote[]> => (await db.getAllAsync<{ record: string; state: NoteState; server_id: string | null; text: string | null; problem: string | null }>('SELECT record, state, server_id, text, problem FROM voice_notes ORDER BY rowid', [])).map((row) => ({
      ...noteRecordSchema.parse(JSON.parse(row.record)), state: row.state, serverId: row.server_id, text: row.text, problem: row.problem === null ? null : problemSchema.parse(JSON.parse(row.problem)),
    })),
    getNoteFile: async (id: string) => (await db.getFirstAsync<{ bytes: Uint8Array }>('SELECT bytes FROM voice_notes WHERE id = ?', [id]))?.bytes ?? null,
    /** The server has the sound now, so it leaves the phone. */
    noteAnswered: (id: string, reply: NoteReply) => write(() => db.runAsync('UPDATE voice_notes SET server_id = ?, state = ?, text = ?, problem = NULL, bytes = zeroblob(0) WHERE id = ?', [reply.id, reply.state === 'pending' ? 'sent' : reply.state, reply.state === 'ready' ? reply.text : null, id])),
    noteProblem: (id: string, problem: Problem, isRefused: boolean) => write(() => db.runAsync(`UPDATE voice_notes SET problem = ?${isRefused ? ", state = 'failed'" : ''} WHERE id = ?`, [JSON.stringify(problem), id])),
    retryNote: (id: string) => write(() => db.runAsync("UPDATE voice_notes SET state = 'waiting', problem = NULL WHERE id = ? AND server_id IS NULL", [id])),
    /** What the engineer has corrected so far. Not in the report yet. */
    editNote: (id: string, text: string) => write(() => db.runAsync("UPDATE voice_notes SET text = ? WHERE id = ? AND state = 'ready'", [text, id])),
    /** The confirmed text goes into the draft and the note ends, in ONE transaction: never lost and never twice. */
    confirmNote: (id: string, draftId: string, form: Form) => together(async () => {
      const { changes: ended } = await db.runAsync("DELETE FROM voice_notes WHERE id = ? AND state = 'ready'", [id])
      const { changes: written } = await db.runAsync('UPDATE drafts SET form = ? WHERE id = ?', [JSON.stringify(form), draftId])
      if (Number(ended) !== 1 || Number(written) !== 1) throw new AppError('conflict')
    }),
    deleteNote: (id: string) => write(() => db.runAsync('DELETE FROM voice_notes WHERE id = ?', [id])),
    /** Waits for a write that has begun. */
    close: async () => { await last; await db.closeAsync() },
  }
}
