export type StablePage<T extends { id: string | number }> = {
  items: T[];
  total: number;
  nextCursor: string | null;
};

export function decodeOffsetCursor(cursor: string | null): number {
  if (!cursor) {
    return 0;
  }
  if (!/^\d+$/.test(cursor)) {
    throw new Error('Invalid pagination cursor');
  }
  const offset = Number(cursor);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('Invalid pagination cursor');
  }
  return offset;
}

export function stablePagination<T extends { id: string | number }>(
  items: T[],
  total: number,
  limit: number,
  offset: number,
): StablePage<T> {
  void limit;
  const nextOffset = offset + items.length;
  return {
    items,
    total,
    nextCursor: nextOffset < total ? String(nextOffset) : null,
  };
}
