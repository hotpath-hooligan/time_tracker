// What a task is called, and what earlier ones with the same name say about a new one (FR-4.5).
import type { DayTask, Label } from './types';

/** FR-2.1: a task's own name, or its label's. undefined if it has neither, as its label is gone. */
export const taskName = (
  task: Pick<DayTask, 'name'>,
  label: Pick<Label, 'name'> | undefined,
): string | undefined => task.name ?? label?.name;

/** What a name was last used for. */
export interface PastTask {
  name: string;
  labelId: string;
  goalId?: string;
}

const keyOf = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();

/** Each name that was used, with the label and goal of its latest task, in the order of `tasks`: latest first. */
export function pastTasks(
  tasks: readonly Pick<DayTask, 'name' | 'labelId' | 'goalId'>[],
  labelOf: (labelId: string) => Pick<Label, 'name'> | undefined,
): PastTask[] {
  const byKey = new Map<string, PastTask>();
  for (const { name: own, labelId, goalId } of tasks) {
    const name = taskName({ name: own }, labelOf(labelId));
    if (name === undefined || byKey.has(keyOf(name))) continue;
    byKey.set(keyOf(name), { name, labelId, goalId });
  }
  return [...byKey.values()];
}

/** The names with `text` in them, those that start with it first. With no text, the latest ones. */
export function matchingTasks(past: readonly PastTask[], text: string, max = 5): PastTask[] {
  const key = keyOf(text);
  const starts = past.filter((p) => keyOf(p.name).startsWith(key));
  const others = past.filter((p) => !starts.includes(p) && keyOf(p.name).includes(key));
  return [...starts, ...others].slice(0, max);
}

/** The one with just that name, however it's capitalized. */
export const sameNamedTask = (past: readonly PastTask[], text: string): PastTask | undefined =>
  past.find((p) => keyOf(p.name) === keyOf(text));
