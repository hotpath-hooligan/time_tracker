// FR-9.11: where a day's time went. Each minute that has passed is counted once: a task's time is its
// label's, and the rest is unknown (FR-13.1), whatever apps were on screen in it. Apps only explain
// unknown time; they're never a part of their own.
import type { TimeRange } from './time';
import { isSystemLabel } from './systemLabels';
import { donePct, isTracked, type DayTask, type ISODate } from './types';

/**
 * Whether a task was done: if not, its time is unknown. One with a system label always was (FR-2.6).
 * Any other was if it has focus time, or the timer is on it now (its first focus is saved only when it
 * ends), or, for an old untracked one, if it was ticked (FR-2.7). `totals` is focus seconds by task id.
 */
export function wasDone(
  task: Pick<DayTask, 'id' | 'labelId' | 'tracked' | 'done'>,
  totals: Record<string, number>,
  timedTaskId?: string,
): boolean {
  if (isSystemLabel(task.labelId) || (!isTracked(task) && task.done)) return true;
  return (totals[task.id] ?? 0) > 0 || task.id === timedTaskId;
}

/** FR-2.8: how much of a task was done, in percent of its length; past 100 when it was more. `totals` is as in wasDone. */
export function pctDone(
  task: Pick<DayTask, 'id' | 'labelId' | 'tracked' | 'done' | 'donePct' | 'startMin' | 'endMin'>,
  totals: Record<string, number>,
): number {
  if (!isTracked(task)) return donePct(task);
  return Math.round(((totals[task.id] ?? 0) / 60 / (task.endMin - task.startMin)) * 100);
}

export interface SpentDay {
  date: ISODate;
  /** How much of the day has gone (dayElapsedMin): 1440 for a past day. */
  elapsedMin: number;
  /** Only the tasks that were done (wasDone). */
  tasks: readonly (TimeRange & { labelId: string })[];
}

export interface TimeSpent {
  /** Minutes per label id, from tasks. */
  labels: Map<string, number>;
  /** The time no task covers, in time order. */
  unknown: (TimeRange & { date: ISODate })[];
  unknownMin: number;
  /** All the time that has passed: the parts add up to this. */
  totalMin: number;
}

const add = <K>(map: Map<K, number>, key: K, n: number) => map.set(key, (map.get(key) ?? 0) + n);

export function timeSpent(days: readonly SpentDay[]): TimeSpent {
  const result: TimeSpent = { labels: new Map(), unknown: [], unknownMin: 0, totalMin: 0 };

  for (const day of days) {
    const elapsed = day.elapsedMin;
    result.totalMin += elapsed;

    // Only what has happened: tasks cut at the current time, in time order.
    const tasks = day.tasks
      .map((t) => ({ labelId: t.labelId, startMin: Math.max(0, t.startMin), endMin: Math.min(elapsed, t.endMin) }))
      .filter((t) => t.endMin > t.startMin)
      .sort((a, b) => a.startMin - b.startMin);

    let coveredTo = 0;
    const unknown = (endMin: number) => {
      if (endMin <= coveredTo) return;
      result.unknown.push({ date: day.date, startMin: coveredTo, endMin });
      result.unknownMin += endMin - coveredTo;
    };
    for (const t of tasks) {
      // Tasks don't overlap; if they ever did, the overlap is counted once, for the earlier task.
      const startMin = Math.max(t.startMin, coveredTo);
      if (t.endMin <= startMin) continue;
      unknown(startMin);
      add(result.labels, t.labelId, t.endMin - startMin);
      coveredTo = t.endMin;
    }
    unknown(elapsed);
  }
  return result;
}

/** A part of the day split (FR-9.11), with its swatch color. */
export interface SplitRow {
  key: string;
  name: string;
  minutes: number;
  color: string;
}

/** Labels named one by one; the rest fold into Other. */
export const SPLIT_LABELS = 6;
export const OTHER_COLOR = '#9ca3af';
export const UNKNOWN_COLOR = 'var(--unknown-fill)';

/**
 * FR-9.11: the parts of `spent`, longest first: at most 6 labels, the rest as Other, then Unknown.
 * Parts under a minute are left out.
 */
export function splitRows(spent: TimeSpent, labelOf: (id: string) => { name: string; color: string } | undefined): SplitRow[] {
  const named = [...spent.labels]
    .map(([id, minutes]) => {
      const label = labelOf(id);
      return { key: `label:${id}`, name: label?.name ?? 'Unknown label', minutes, color: label?.color ?? OTHER_COLOR };
    })
    .filter((r) => r.minutes >= 1)
    .sort((a, b) => b.minutes - a.minutes);
  const rows = named.slice(0, SPLIT_LABELS);
  const otherMin = named.slice(SPLIT_LABELS).reduce((sum, r) => sum + r.minutes, 0);
  if (otherMin >= 1) rows.push({ key: 'other', name: 'Other', minutes: otherMin, color: OTHER_COLOR });
  if (spent.unknownMin >= 1) rows.push({ key: 'unknown', name: 'Unknown', minutes: spent.unknownMin, color: UNKNOWN_COLOR });
  return rows;
}
