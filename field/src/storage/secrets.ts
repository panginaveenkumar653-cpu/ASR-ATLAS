// Android Keystore, through expo-secure-store. The only place for tokens and database keys.
import * as SecureStore from 'expo-secure-store'
import { z } from 'zod'
import { tokensSchema, type TokenKeeper, type Tokens } from '../api/client'

export const userSchema = z.object({ id: z.string().min(1), name: z.string().nullable(), role: z.string(), jurisdiction: z.object({ name: z.string().nullable() }).nullable() })
export type User = z.infer<typeof userSchema>

const USER = 'user'
const TOKENS = 'tokens'
function parse<T>(text: string | null, schema: z.ZodType<T>): T | null {
  if (text === null) return null
  try { return schema.safeParse(JSON.parse(text)).data ?? null } catch { return null }
}
export const loadUser = async () => parse(await SecureStore.getItemAsync(USER), userSchema)
export const loadTokens = async () => parse(await SecureStore.getItemAsync(TOKENS), tokensSchema)
export const saveUser = (user: User) => SecureStore.setItemAsync(USER, JSON.stringify(user))
export async function forgetSession() {
  await SecureStore.deleteItemAsync(TOKENS)
  await SecureStore.deleteItemAsync(USER)
}

/** `onExpire` is told when the server ends the session. */
export function createKeeper(first: Tokens | null, onExpire: () => void): TokenKeeper & { close: () => Promise<void> } {
  let tokens = first
  let isClosed = false
  let last: Promise<unknown> = Promise.resolve()
  // One write after another, so an older token can never land on a newer one.
  const write = (job: () => Promise<void>) => { const next = last.then(job, job); last = next.catch(() => {}); return next }
  return {
    get: () => tokens,
    save: (next) => {
      if (isClosed) return Promise.resolve()
      tokens = next
      return write(() => SecureStore.setItemAsync(TOKENS, JSON.stringify(next)))
    },
    expire: async () => {
      if (isClosed) return
      tokens = null
      onExpire()
      await write(() => SecureStore.deleteItemAsync(TOKENS))
    },
    close: async () => { isClosed = true; tokens = null; await last },
  }
}
