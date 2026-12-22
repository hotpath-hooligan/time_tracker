import type { TodoItem } from './types';

type Item = Pick<TodoItem, 'id' | 'parentId'>;

/**
 * FR-8.4: a goal's checklist as objectives, each with its sub-objectives in the order they were
 * added. A sub-objective whose objective is gone (deleted on another device) counts as an objective.
 */
export function groupItems<T extends Item & Pick<TodoItem, 'createdAt'>>(
  items: readonly T[],
): { top: T[]; subsOf: Map<string, T[]> } {
  const ids = new Set(items.map((i) => i.id));
  const top: T[] = [];
  const subsOf = new Map<string, T[]>();
  for (const item of items) {
    if (item.parentId !== undefined && ids.has(item.parentId)) {
      const subs = subsOf.get(item.parentId);
      if (subs) subs.push(item);
      else subsOf.set(item.parentId, [item]);
    } else top.push(item);
  }
  for (const subs of subsOf.values()) subs.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return { top, subsOf };
}

/** The items with no sub-objectives: those whose hours and ticks count, since an objective with subs is made of them. */
export function leafItems<T extends Partial<Item>>(items: readonly T[]): T[] {
  const ids = new Set<string | undefined>(items.map((i) => i.id));
  const parents = new Set<string | undefined>(items.flatMap((i) => (i.parentId !== undefined && ids.has(i.parentId) ? [i.parentId] : [])));
  return items.filter((i) => !parents.has(i.id));
}

/** FR-12.7: a checklist is complete once it has items and every one is ticked. */
export const isChecklistDone = (items: readonly (Item & Pick<TodoItem, 'done'>)[]): boolean => {
  const leaves = leafItems(items);
  return leaves.length > 0 && leaves.every((i) => i.done);
};

/** FR-8.2: an objective's hours, the total of its sub-objectives' once it has any. undefined while one lacks hours. */
export function itemHoursMin(
  item: Pick<TodoItem, 'durationMin'>,
  subs: readonly Pick<TodoItem, 'durationMin'>[] | undefined,
): number | undefined {
  if (!subs || subs.length === 0) return item.durationMin;
  if (subs.some((s) => s.durationMin === undefined)) return undefined;
  return subs.reduce((sum, s) => sum + s.durationMin!, 0);
}
