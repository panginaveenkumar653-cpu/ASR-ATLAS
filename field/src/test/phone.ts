// A pretend phone for the tests. Its files and secure storage outlive a restart of the app, as on a real phone.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const phone = {
  folder: '',
  secrets: new Map<string, string>(),
  hasEncryption: true,
  network: { isConnected: true as boolean | null, isInternetReachable: true as boolean | null },
  location: { granted: true, isOn: true, spot: { latitude: 0.1, longitude: 0.1 } as { latitude: number; longitude: number } | null },
  link: null as string | null,
  /** What the camera sees next. `level` is the light, `detail` how sharp it is. */
  camera: { permission: 'authorized' as 'authorized' | 'not-determined' | 'denied', answer: true, level: 128, detail: 60, serial: 0, isRepeat: false },
  gps: { accuracy: 6 as number | null, isMock: false, isSilent: false, isStale: false, watchers: new Set<() => void>() },
  /** `openFile`: the recorder's own file is still there. */
  voice: { isAllowed: true, openFile: false },
  listeners: new Set<() => void>(),
  openFiles: new Set<{ close: () => void; exec: (sql: string) => void; prepare: (sql: string) => { get: () => unknown } }>(),
  /** The storage is full: the open files cannot grow any more. SQLite itself gives the error. */
  fillStorage() { for (const file of this.openFiles) file.exec(`PRAGMA max_page_count = ${(file.prepare('PRAGMA page_count').get() as { page_count: number }).page_count}`) },
  freeStorage() { for (const file of this.openFiles) file.exec('PRAGMA max_page_count = 1000000') },
  /** The app is stopped, as when it is swiped away: its files are let go, without a tidy goodbye. */
  stopApp() { for (const file of this.openFiles) file.close(); this.openFiles.clear() },
  setOnline(isOnline: boolean) { this.network = { isConnected: isOnline, isInternetReachable: isOnline }; for (const listener of this.listeners) listener() },
  reset() {
    this.folder = mkdtempSync(join(tmpdir(), 'atlas-field-'))
    this.secrets.clear(); this.hasEncryption = true; this.link = null
    this.camera = { permission: 'authorized', answer: true, level: 128, detail: 60, serial: 0, isRepeat: false }
    this.voice = { isAllowed: true, openFile: false }
    this.gps = { accuracy: 6, isMock: false, isSilent: false, isStale: false, watchers: new Set() }
    this.network = { isConnected: true, isInternetReachable: true }
    this.location = { granted: true, isOn: true, spot: { latitude: 0.1, longitude: 0.1 } }
  },
  remove() { this.stopApp(); if (this.folder) rmSync(this.folder, { recursive: true, force: true, maxRetries: 5 }) },
}
