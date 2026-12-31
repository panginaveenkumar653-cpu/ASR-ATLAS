import type { Client } from '../api/client'
import { AppError, isKind } from '../api/errors'
import type { Store } from '../storage/store'
import { configSchema } from '../capture/model'
import { roundPageSchema, type Work } from './model'

/**
 * Loads the whole round, then saves it in one step. A break in the middle leaves the older round as it was.
 * The photos come after, one by one. One that fails is counted as missing and asked for again next time.
 */
export async function updateRound(client: Client, store: Store, onSaved: () => void = () => {}): Promise<void> {
  const works: Work[] = []
  let cursor: string | null = null
  let total = 0
  do {
    const page: Awaited<ReturnType<typeof loadPage>> = await loadPage(client, cursor)
    works.push(...page.items)
    ;({ total, nextCursor: cursor } = page)
    if (page.items.length === 0) break
  } while (cursor)
  if (works.length !== total || new Set(works.map(({ id }) => id)).size !== total) throw new AppError('badReply') // never save part of a round as if it were all
  await store.saveRound(works, new Date().toISOString())
  // Without new limits the older ones stay. Without any, photos go for review and say why.
  await client.request('/config', configSchema).then(({ gpsLimits }) => store.saveLimits(gpsLimits), () => {})
  onSaved() // the works can be shown while the photos are still coming

  for (const id of await store.missingPhotoIds()) {
    try {
      await store.savePhoto(id, await client.getPhoto(id))
    } catch (error) {
      if (isKind(error, 'unreachable') || isKind(error, 'signedOut')) return // the others would fail too
    }
  }
}
const loadPage = (client: Client, cursor: string | null) => client.request(`/field/my-round${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, roundPageSchema)
