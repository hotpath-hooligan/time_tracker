/** One row of a day laid out as a timeline: a block, or free time between two blocks. */
export type TimelineItem<T> = { kind: 'block'; block: T } | { kind: 'gap'; startMin: number; endMin: number };

/** Free time shorter than this isn't shown: a few minutes between blocks is just a changeover. */
export const MIN_GAP_MIN = 15;

/** Lays out blocks (which don't overlap) in time order, with the free time between them. */
export function timeline<T extends { startMin: number; endMin: number }>(blocks: T[]): TimelineItem<T>[] {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin);
  const items: TimelineItem<T>[] = [];
  sorted.forEach((block, i) => {
    const freeFrom = i > 0 ? sorted[i - 1].endMin : null;
    if (freeFrom !== null && block.startMin - freeFrom >= MIN_GAP_MIN) {
      items.push({ kind: 'gap', startMin: freeFrom, endMin: block.startMin });
    }
    items.push({ kind: 'block', block });
  });
  return items;
}
