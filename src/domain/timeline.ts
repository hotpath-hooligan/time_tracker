/** One row of a day laid out as a timeline: a block, free time between two blocks, or the current time. */
export type TimelineItem<T> =
  | { kind: 'block'; block: T }
  | { kind: 'gap'; startMin: number; endMin: number }
  | { kind: 'now'; min: number };

/** Free time shorter than this isn't shown: a few minutes between blocks is just a changeover. */
export const MIN_GAP_MIN = 15;

/**
 * Lays out blocks (which don't overlap) in time order, with the free time between them. Given
 * `nowMin`, it also places the current time, unless that falls inside a block (the block itself
 * shows it). When now is in free time, the gap after it counts only the free time still to come.
 */
export function timeline<T extends { startMin: number; endMin: number }>(blocks: T[], nowMin?: number): TimelineItem<T>[] {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin);
  const items: TimelineItem<T>[] = [];
  const nowInBlock = nowMin !== undefined && sorted.some((b) => nowMin >= b.startMin && nowMin < b.endMin);
  let nowPlaced = nowMin === undefined || nowInBlock || sorted.length === 0;

  sorted.forEach((block, i) => {
    let freeFrom = i > 0 ? sorted[i - 1].endMin : null;
    // Now isn't in any block, so if it's before this one, it's in the free time just before it.
    if (!nowPlaced && nowMin! < block.startMin) {
      items.push({ kind: 'now', min: nowMin! });
      nowPlaced = true;
      if (freeFrom !== null) freeFrom = Math.max(freeFrom, nowMin!);
    }
    if (freeFrom !== null && block.startMin - freeFrom >= MIN_GAP_MIN) {
      items.push({ kind: 'gap', startMin: freeFrom, endMin: block.startMin });
    }
    items.push({ kind: 'block', block });
  });
  if (!nowPlaced) items.push({ kind: 'now', min: nowMin! });
  return items;
}
