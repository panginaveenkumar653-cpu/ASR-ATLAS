// Only the native modules are replaced. The database is real SQLite, but NOT encrypted: that needs a phone.
import { timeoutManager, type TimeoutProvider } from '@tanstack/react-query'

process.env.EXPO_PUBLIC_API_URL = 'https://api.invalid/api/v1'

// The 5-minute timers of the cache must not keep the tests alive after they end.
timeoutManager.setTimeoutProvider({ setTimeout: (job: () => void, ms: number) => setTimeout(job, ms).unref(), clearTimeout: (id) => clearTimeout(id), setInterval: (job: () => void, ms: number) => setInterval(job, ms).unref(), clearInterval: (id) => clearInterval(id) } satisfies TimeoutProvider<NodeJS.Timeout>)

jest.mock('expo-secure-store', () => {
  const { phone } = jest.requireActual('./phone') as typeof import('./phone')
  return {
    getItem: (key: string) => phone.secrets.get(key) ?? null,
    getItemAsync: async (key: string) => phone.secrets.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { phone.secrets.set(key, value) },
    deleteItemAsync: async (key: string) => { phone.secrets.delete(key) },
  }
})
jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual('node:crypto') as typeof import('node:crypto')
  return { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async (_: string, text: string) => crypto.createHash('sha256').update(text).digest('hex'), randomUUID: () => crypto.randomUUID(), digest: async (_: string, bytes: Uint8Array) => new Uint8Array(crypto.createHash('sha256').update(bytes).digest()).buffer, getRandomBytes: (size: number) => new Uint8Array(crypto.randomBytes(size)) }
})
jest.mock('expo-sqlite', () => {
  const { phone } = jest.requireActual('./phone') as typeof import('./phone')
  const { DatabaseSync } = jest.requireActual('node:sqlite') as typeof import('node:sqlite')
  const { join } = jest.requireActual('node:path') as typeof import('node:path')
  return {
    openDatabaseAsync: async (name: string) => {
      const db = new DatabaseSync(join(phone.folder, name))
      phone.openFiles.add(db)
      return {
        execAsync: async (sql: string) => { db.exec(sql) },
        runAsync: async (sql: string, params: string[] = []) => db.prepare(sql).run(...params),
        getFirstAsync: async (sql: string, params: string[] = []) => (sql === 'PRAGMA cipher_version' ? (phone.hasEncryption ? { cipher_version: 'test' } : null) : db.prepare(sql).get(...params) ?? null),
        getAllAsync: async (sql: string, params: string[] = []) => db.prepare(sql).all(...params),
        closeAsync: async () => { phone.openFiles.delete(db); db.close() },
      }
    },
  }
})
jest.mock('expo-audio', () => {
  const { phone } = jest.requireActual('./phone') as typeof import('./phone')
  class AudioRecorder { uri: string | null = null; prepareToRecordAsync = async () => {}; record() {} async stop() { this.uri = 'file:///cache/Audio/note.m4a'; phone.voice.openFile = true } release() {} }
  return { AudioModule: { AudioRecorder }, requestRecordingPermissionsAsync: async () => ({ granted: phone.voice.isAllowed }), setAudioModeAsync: async () => {} }
})
jest.mock('expo-file-system', () => {
  const { phone } = jest.requireActual('./phone') as typeof import('./phone')
  return { Paths: { cache: 'file:///cache' }, Directory: class { get exists() { return phone.voice.openFile } delete() { phone.voice.openFile = false } }, File: class { bytes = async () => new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]) } }
})
jest.mock('expo-location', () => {
  const { phone } = jest.requireActual('./phone') as typeof import('./phone')
  const permission = async () => ({ granted: phone.location.granted, canAskAgain: true })
  const position = async () => (phone.location.spot ? { coords: phone.location.spot } : null)
  const watchPositionAsync = async (_: object, tell: (fix: object) => void) => {
    const opened = Date.now()
    const send = () => { if (!phone.gps.isSilent && phone.location.spot) tell({ coords: { ...phone.location.spot, accuracy: phone.gps.accuracy }, timestamp: phone.gps.isStale ? opened - 60_000 : Date.now(), mocked: phone.gps.isMock }) }
    const timer = setInterval(send, 15)
    phone.gps.watchers.add(send)
    return { remove: () => { clearInterval(timer); phone.gps.watchers.delete(send) } }
  }
  const watchHeadingAsync = async (tell: (heading: object) => void) => { tell({ magHeading: 90, trueHeading: -1, accuracy: 2 }); return { remove: () => {} } }
  return { Accuracy: { Balanced: 3, BestForNavigation: 6 }, getForegroundPermissionsAsync: permission, requestForegroundPermissionsAsync: permission, hasServicesEnabledAsync: async () => phone.location.isOn, getLastKnownPositionAsync: position, getCurrentPositionAsync: position, watchPositionAsync, watchHeadingAsync }
})
jest.mock('@react-native-community/netinfo', () => {
  const { phone } = jest.requireActual('./phone') as typeof import('./phone')
  const { useSyncExternalStore } = jest.requireActual('react') as typeof import('react')
  return { __esModule: true, default: { configure: () => {} }, useNetInfo: () => useSyncExternalStore((listener) => { phone.listeners.add(listener); return () => { phone.listeners.delete(listener) } }, () => phone.network) }
})
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default)
jest.mock('expo-application', () => ({ nativeApplicationVersion: '0.1.0', nativeBuildVersion: '1' }))
jest.mock('@react-native-community/slider', () => {
  const { createElement } = jest.requireActual('react') as typeof import('react')
  const { View } = jest.requireActual('react-native') as typeof import('react-native')
  return { __esModule: true, default: (props: object) => createElement(View, props) }
})
jest.mock('react-native-vision-camera', () => {
  const { phone } = jest.requireActual('./phone') as typeof import('./phone')
  const { createElement, useEffect, useState } = jest.requireActual('react') as typeof import('react')
  const { View } = jest.requireActual('react-native') as typeof import('react-native')
  const picture = (width: number, height: number) => {
    const bytes = new Uint8Array(width * height * 4)
    for (let at = 0; at < width * height; at += 1) bytes.fill(phone.camera.level + ((at + Math.floor(at / width)) % 2 ? phone.camera.detail : -phone.camera.detail) / 2, at * 4, at * 4 + 3)
    return { buffer: bytes.buffer, width, height, pixelFormat: 'RGBA' }
  }
  const image = (width: number, height: number): object => ({ width, height, dispose: () => {}, resizeAsync: async (w: number, h: number) => image(w / 8, h / 8), toRawPixelDataAsync: async () => picture(width, height) })
  const output = {
    capturePhoto: async () => {
      if (!phone.camera.isRepeat) phone.camera.serial += 1
      return { dispose: () => {}, getFileDataAsync: async () => new Uint8Array([0xff, 0xd8, 0xff, phone.camera.serial]).buffer, toImageAsync: async () => image(1536, 2048) }
    },
  }
  return {
    useCameraDevice: () => ({ id: 'back' }),
    usePhotoOutput: () => output,
    useCameraPermission: () => {
      const [status, setStatus] = useState(phone.camera.permission)
      return { status, hasPermission: status === 'authorized', canRequestPermission: status === 'not-determined', requestPermission: async () => { phone.camera.permission = phone.camera.answer ? 'authorized' : 'denied'; setStatus(phone.camera.permission); return phone.camera.answer } }
    },
    Camera: ({ isActive, onStarted }: { isActive: boolean; onStarted: () => void }) => { useEffect(() => { if (isActive) onStarted() }, [isActive]); return createElement(View, { testID: 'live-camera' }) },
  }
})
