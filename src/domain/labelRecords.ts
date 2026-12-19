// FR-9.12 to FR-9.14: what a label has built up over all its time: its streak, its hours and its best week.
import { periodOf, type Period } from './period';
import { isSystemLabel } from './systemLabels';
import { wasDone } from './timeSpent';
import { donePct, isTracked, type DayTask, type FocusSession, type ISODate } from './types';

export interface LabelRecord {
  /** Days in a row it was done, of the days it was planned. */
  streakDays: number;
  /** All that was done of it: its focus, not the whole of its tasks' time. */
  totalMin: number;
  /** The Monday of the week with the most done. null until a week beats one before it. */
  bestWeek: ISODate | null;
}

interface Input {
  /** Every task of the labels, up to today. */
  tasks: readonly DayTask[];
  /** The focus sessions of `tasks`. */
  sessions: readonly Pick<FocusSession, 'dayTaskId' | 'focusSec'>[];
  today: ISODate;
  timedTaskId?: string;
}

/**
 * Each label's record, by label id. Not for system labels, as sleep is nothing to keep up or to beat
 * (FR-2.6), nor for labels that only ever had untracked time (FR-2.7), such as an old lunch.
 */
export function labelRecords({ tasks, sessions, today, timedTaskId }: Input): Map<string, LabelRecord> {
  const focusSec: Record<string, number> = {};
  for (const s of sessions) focusSec[s.dayTaskId] = (focusSec[s.dayTaskId] ?? 0) + s.focusSec;
  const doneMin = (t: DayTask) =>
    isTracked(t) ? (focusSec[t.id] ?? 0) / 60 : ((t.endMin - t.startMin) * donePct(t)) / 100;

  const byDate = new Map<ISODate, DayTask[]>();
  for (const t of tasks) {
    if (t.date > today || isSystemLabel(t.labelId)) continue;
    const day = byDate.get(t.date);
    if (day) day.push(t);
    else byDate.set(t.date, [t]);
  }

  const records = new Map<string, LabelRecord>();
  const focused = new Set<string>();
  /** The label's minutes in the week being added up, and in its longest one before that. */
  const weeks = new Map<string, { week: ISODate; min: number; mostMin: number }>();

  let thisWeek: Period | undefined;

  for (const date of [...byDate.keys()].sort()) {
    const planned = byDate.get(date) ?? [];
    const done = planned.filter((t) => wasDone(t, focusSec, timedTaskId));
    const doneLabels = new Set(done.map((t) => t.labelId));
    for (const t of done) if (isTracked(t)) focused.add(t.labelId);

    for (const labelId of new Set(planned.map((t) => t.labelId))) {
      let record = records.get(labelId);
      if (!record) records.set(labelId, (record = { streakDays: 0, totalMin: 0, bestWeek: null }));
      if (doneLabels.has(labelId)) record.streakDays++;
      // Today can still be done, so it doesn't end a streak until it's over.
      else if (date < today) record.streakDays = 0;
    }

    // Looked up once a week, not once a day: it's most of the work over years of days.
    if (!thisWeek || date > thisWeek.to) thisWeek = periodOf('week', date);
    const week = thisWeek.from;
    for (const t of done) {
      const { labelId } = t;
      const min = doneMin(t);
      const record = records.get(labelId)!;
      record.totalMin += min;
      const before = weeks.get(labelId);
      const current =
        before?.week === week ? before : { week, min: 0, mostMin: before ? Math.max(before.mostMin, before.min) : 0 };
      current.min += min;
      weeks.set(labelId, current);
      if (current.mostMin > 0 && current.min > current.mostMin) record.bestWeek = week;
    }
  }
  return new Map([...records].filter(([labelId]) => focused.has(labelId)));
}

/** FR-9.12: a goal's streak: that of its labels' tasks taken together, as if they had one label. */
export function combinedStreakDays(input: Input): number {
  const tasks = input.tasks.filter((t) => !isSystemLabel(t.labelId)).map((t) => ({ ...t, labelId: 'goal' }));
  return labelRecords({ ...input, tasks }).get('goal')?.streakDays ?? 0;
}

/** FR-9.13: the milestone `totalMin` is on its way to: 10h, 25h, 50h, then ten times those, and so on. */
export function nextMilestoneMin(totalMin: number): number {
  for (let scale = 60; ; scale *= 10) {
    const next = [10, 25, 50].find((hours) => hours * scale > totalMin);
    if (next !== undefined) return next * scale;
  }
}
