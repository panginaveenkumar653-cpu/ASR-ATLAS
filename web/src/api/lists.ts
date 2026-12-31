import { z } from 'zod'
import { request } from './client'

/** Loads every page of a list. For lists that stay short, such as the officers of one work. */
export async function requestAll<T>(path: string, item: z.ZodType<T>, signal: AbortSignal): Promise<T[]> {
  const schema = z.object({ items: z.array(item), total: z.number().int().nonnegative(), nextCursor: z.string().nullable() })
  const items: T[] = []
  let cursor: string | null = null
  do {
    const page: z.infer<typeof schema> = await request(cursor ? `${path}${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}` : path, { schema, signal })
    items.push(...page.items)
    cursor = page.items.length > 0 && items.length < page.total ? page.nextCursor : null
  } while (cursor)
  return items
}
