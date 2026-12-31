// Everything that touches protected storage on the phone.
import * as Crypto from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import * as SQLite from 'expo-sqlite'
import { toHex } from './logic/base64.js'
import { createStore } from './logic/store.js'

export async function sha256(bytes) {
  return toHex(new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes)))
}

export async function loadSession() {
  const text = await SecureStore.getItemAsync('session')
  return text ? JSON.parse(text) : null
}
export const saveSession = (session) => SecureStore.setItemAsync('session', JSON.stringify(session))
export const clearSession = () => SecureStore.deleteItemAsync('session')

// Each user has their own encrypted file and key, so one user never sees or sends another's reports.
const openStores = new Map() // a database is unlocked once, even if the user signs in again

export async function openStore(userId) {
  if (!openStores.has(userId)) openStores.set(userId, await unlockStore(userId))
  return openStores.get(userId)
}

async function unlockStore(userId) {
  const name = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, userId)).slice(0, 24)
  const keyName = `database-key-${name}`
  let key = await SecureStore.getItemAsync(keyName)
  if (!key) {
    key = toHex(Crypto.getRandomBytes(32))
    await SecureStore.setItemAsync(keyName, key) // saved first, so the file can always be opened again
  }
  const db = await SQLite.openDatabaseAsync(`${name}.db`)
  await db.execAsync(`PRAGMA key = "x'${key}'"`)
  // Without SQLCipher the key is ignored and data is stored openly. Refuse to run like that.
  const cipher = await db.getFirstAsync('PRAGMA cipher_version')
  if (!cipher) {
    await db.closeAsync()
    throw new Error('This build has no database encryption, so it will not store anything. Rebuild the app.')
  }
  await db.getFirstAsync('SELECT count(*) FROM sqlite_master') // fails if the key is wrong
  return createStore(db)
}

export const readPhoto = (uri) => new File(uri).bytes()
export function deletePhotoFile(uri) {
  const file = new File(uri)
  if (file.exists) file.delete()
}
// The camera writes a temporary file first. Remove any left by a crash.
export function clearCameraFiles() {
  const folder = new Directory(Paths.cache, 'Camera')
  if (folder.exists) folder.delete()
}
