import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import * as SQLite from 'expo-sqlite'
import { AppError } from '../api/errors'
import { createStore, type Store } from './store'

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

/** Each user has an own encrypted file and an own key. So one engineer never sees or sends another's reports. */
export async function openStore(userId: string): Promise<Store> {
  const name = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, userId)).slice(0, 24)
  const keyName = `database-key-${name}`
  let key = await SecureStore.getItemAsync(keyName)
  const isNewKey = key === null
  if (key === null) {
    key = toHex(Crypto.getRandomBytes(32))
    await SecureStore.setItemAsync(keyName, key) // saved first, so the file can always be opened again
  }
  const db = await SQLite.openDatabaseAsync(`${name}.db`, { useNewConnection: true })
  try {
    await db.execAsync(`PRAGMA key = "x'${key}'"`)
    // Without SQLCipher the key is ignored and data would be stored openly, with no error. Refuse to run like that.
    if (!(await db.getFirstAsync('PRAGMA cipher_version'))) throw new AppError('noEncryption')
    await db.getFirstAsync('SELECT count(*) FROM sqlite_master').catch(() => { throw new AppError('locked') }) // the key does not fit
    return await createStore(db)
  } catch (error) {
    await db.closeAsync().catch(() => {})
    // A new key that does not fit an old file is of no use. The file itself is never deleted.
    if (isNewKey && error instanceof AppError && error.kind === 'locked') await SecureStore.deleteItemAsync(keyName)
    throw error
  }
}
