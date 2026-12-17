import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { DayTask, FocusSession, Goal, ISODate } from './types';

export interface GoalStats {
  doneMin: number;
  targetMin: number;
  scheduledToDateMin: number; // FR-9.5: blocks that have ended by now
  scheduledTotalMin: number;
  expectedMin: number;
  aheadBehindMin: number; // positive = ahead
  nothingScheduled: boolean; // FR-9.4: fallback to calendar-day pace was used
}

/**
 * FR-9. `dayTasks` and `sessions` must already be filtered to the goal's label and date range
 * (the [labelId+date] index query does this). `nowMin` is the time of day, in minutes since
 * midnight: a block of today counts toward "expected" only once it has ended (FR-9.5).
 */
export function computeGoalStats(
  goal: Goal,
  dayTasks: readonly Pick<DayTask, 'date' | 'startMin' | 'endMin'>[],
  sessions: readonly Pick<FocusSession, 'date' | 'focusSec'>[],
  today: ISODate,
  nowMin: number,
): GoalStats {
  const inRange = (d: ISODate) => d >= goal.startDate && d <= goal.endDate;

  let doneMin = 0;
  for (const s of sessions) {
    if (inRange(s.date) && s.date <= today) doneMin += s.focusSec / 60;
  }

  let scheduledToDateMin = 0;
  let scheduledTotalMin = 0;
  for (const t of dayTasks) {
    if (!inRange(t.date)) continue;
    const len = t.endMin - t.startMin;
    scheduledTotalMin += len;
    if (t.date < today || (t.date === today && t.endMin <= nowMin)) scheduledToDateMin += len;
  }

  const nothingScheduled = scheduledTotalMin === 0;
  const expectedMin = nothingScheduled
    ? goal.targetMin * calendarFraction(goal, today)
    : (goal.targetMin * scheduledToDateMin) / scheduledTotalMin;

  return {
    doneMin,
    targetMin: goal.targetMin,
    scheduledToDateMin,
    scheduledTotalMin,
    expectedMin,
    aheadBehindMin: doneMin - expectedMin,
    nothingScheduled,
  };
}

/** Share of the goal's range that has passed, in full days: today counts only once it is over (FR-9.4). 0..1. */
function calendarFraction(goal: Goal, today: ISODate): number {
  const start = parseISO(goal.startDate);
  const totalDays = differenceInCalendarDays(parseISO(goal.endDate), start) + 1;
  const elapsed = differenceInCalendarDays(parseISO(today), start);
  return Math.min(Math.max(elapsed, 0), totalDays) / totalDays;
}

