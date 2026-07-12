export interface FilterResult {
  newIds: string[];
  /** True once the stop condition (consecutive known IDs) was reached. */
  stop: boolean;
}

/**
 * X's bookmarks timeline is ordered by bookmark-time, newest first, so unsynced
 * items form a contiguous block at the top. Stop after `stopAfterKnown`
 * consecutive known IDs — a margin against minor reordering.
 */
export function filterNew(
  ids: readonly string[],
  isKnown: (id: string) => boolean,
  stopAfterKnown = 3,
): FilterResult {
  const newIds: string[] = [];
  let consecutiveKnown = 0;
  for (const id of ids) {
    if (isKnown(id)) {
      consecutiveKnown += 1;
      if (consecutiveKnown >= stopAfterKnown) return { newIds, stop: true };
    } else {
      consecutiveKnown = 0;
      newIds.push(id);
    }
  }
  return { newIds, stop: false };
}
