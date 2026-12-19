// FR-13.8: how much of each day is accounted for, for the rings in Today's calendar.
import { MINUTES_PER_DAY } from './time';
import { dayElapsedMin, unknownTime } from './timeline';
import { wasDone } from './timeSpent';
import type { DayTask, FocusSession, ISODate } from './types';

/** From this share on, a day counts as full: it needn't be accounted for to the minute. */
export const FULL_DAY = 0.9;

interface Input {
  tasks: readonly DayTask[];
  /** The focus sessions of `tasks`. */
  sessions: readonly Pick<FocusSession, 'dayTaskId' | 'focusSec'>[];
  today: ISODate;
  nowMin: number;
  timedTaskId?: string;
}

/**
 * The share of each day's 24 hours that isn't unknown (FR-13.1), 0 to 1, and 1 for a full day.
 * Today's grows as the day goes. A day where nothing was done isn't in it, nor is one still to come.
 */
export function accountedByDay({ tasks, sessions, today, nowMin, timedTaskId }: Input): Map<ISODate, number> {
  const totals: Record<string, number> = {};
  for (const s of sessions) totals[s.dayTaskId] = (totals[s.dayTaskId] ?? 0) + s.focusSec;

  const doneOn = new Map<ISODate, DayTask[]>();
  for (const t of tasks) {
    if (t.startMin >= dayElapsedMin(t.date, today, nowMin) || !wasDone(t, totals, timedTaskId)) continue;
    const day = doneOn.get(t.date);
    if (day) day.push(t);
    else doneOn.set(t.date, [t]);
  }

  return new Map(
    [...doneOn].map(([date, done]) => {
      const elapsedMin = dayElapsedMin(date, today, nowMin);
      const unknownMin = unknownTime(done, elapsedMin).reduce((sum, r) => sum + r.endMin - r.startMin, 0);
      const share = (elapsedMin - unknownMin) / MINUTES_PER_DAY;
      return [date, share >= FULL_DAY ? 1 : share];
    }),
  );
}
