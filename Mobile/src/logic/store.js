// What the phone keeps. `db` is the encrypted expo-sqlite database on the phone.
// Report status: pending -> sent, or pending -> blocked when the server says no.
export async function createStore(db) {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      workId TEXT NOT NULL,
      viewpointId TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending', 'blocked', 'sent')),
      payload TEXT NOT NULL,
      photo BLOB,
      recordedAt TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      lastError TEXT,
      confirmedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS overlays (photoId TEXT PRIMARY KEY, base64 TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS downloads (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  `)
  const COLUMNS = 'id, workId, viewpointId, status, payload, recordedAt, attempts, lastError, confirmedAt, photo IS NOT NULL AS hasPhoto'
  const toReport = (row) => ({ ...row, hasPhoto: row.hasPhoto === 1, payload: JSON.parse(row.payload) })

  return {
    // Report and photo go in with ONE insert, so a crash can never leave half of it.
    async saveReport({ id, payload, photo }) {
      await db.runAsync(
        `INSERT INTO reports (id, workId, viewpointId, status, payload, photo, recordedAt)
         VALUES (?, ?, ?, 'pending', ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [id, payload.workId, payload.viewpointId, JSON.stringify(payload), photo, payload.recordedAt],
      )
      const saved = await db.getFirstAsync('SELECT length(photo) AS size FROM reports WHERE id = ?', [id])
      if (!saved || (saved.size ?? 0) !== (photo?.length ?? 0)) throw new Error('not-saved')
    },
    async listReports() {
      return (await db.getAllAsync(`SELECT ${COLUMNS} FROM reports ORDER BY recordedAt DESC`, [])).map(toReport)
    },
    async listWaiting({ includeBlocked }) {
      const rows = await db.getAllAsync(
        `SELECT ${COLUMNS} FROM reports WHERE status = 'pending' OR (? = 1 AND status = 'blocked') ORDER BY recordedAt`,
        [includeBlocked ? 1 : 0],
      )
      return rows.map(toReport)
    },
    async getPhoto(id) {
      return (await db.getFirstAsync('SELECT photo FROM reports WHERE id = ?', [id]))?.photo ?? null
    },
    async markFailed(id, message, blocked) {
      await db.runAsync(
        `UPDATE reports SET attempts = attempts + 1, lastError = ?, status = ? WHERE id = ? AND status <> 'sent'`,
        [message, blocked ? 'blocked' : 'pending', id],
      )
    },
    // Called only after the server has confirmed the report AND this exact photo.
    async markSent(id, confirmedAt) {
      await db.runAsync(
        `UPDATE reports SET status = 'sent', photo = NULL, lastError = NULL, confirmedAt = ? WHERE id = ?`,
        [confirmedAt, id],
      )
    },
    async latestLocalPhotoFor(viewpointId) {
      const row = await db.getFirstAsync(
        `SELECT photo, recordedAt FROM reports WHERE viewpointId = ? AND photo IS NOT NULL ORDER BY recordedAt DESC LIMIT 1`, [viewpointId])
      return row ?? null
    },
    async saveWorks(data, downloadedAt) {
      await db.runAsync('INSERT OR REPLACE INTO downloads (name, value) VALUES (?, ?)', ['works', JSON.stringify({ ...data, downloadedAt })])
    },
    async getWorks() {
      const row = await db.getFirstAsync('SELECT value FROM downloads WHERE name = ?', ['works'])
      return row ? JSON.parse(row.value) : null
    },
    async listOverlayIds() {
      return (await db.getAllAsync('SELECT photoId FROM overlays', [])).map((row) => row.photoId)
    },
    async saveOverlay(photoId, base64) {
      await db.runAsync('INSERT OR REPLACE INTO overlays (photoId, base64) VALUES (?, ?)', [photoId, base64])
    },
    async getOverlay(photoId) {
      return (await db.getFirstAsync('SELECT base64 FROM overlays WHERE photoId = ?', [photoId]))?.base64 ?? null
    },
    async removeOverlay(photoId) {
      await db.runAsync('DELETE FROM overlays WHERE photoId = ?', [photoId])
    },
  }
}
