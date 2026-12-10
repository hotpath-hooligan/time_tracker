import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { DayTask, FocusSession, Goal, ISODate } from './types';

export interface GoalStats {
  doneMin: number;
  targetMin: number;
  scheduledToDateMin: number;
  scheduledTotalMin: number;
  expectedMin: number;
  aheadBehindMin: number; // positive = ahead
  plannedRemainingMin: number;
  projectedMin: number;
  nothingScheduled: boolean; // FR-9.4: fallback to calendar-day pace was used
  shortfallMin: number; // FR-9.3: > 0 when the plan can't reach the target
}

/**
 * FR-9. `dayTasks` and `sessions` must already be filtered to the goal's label
 * and date range (the [labelId+date] index query does this).
 * Today's scheduled minutes count in full toward "to date" (FR-9.5).
 */
export function computeGoalStats(
  goal: Goal,
  dayTasks: readonly Pick<DayTask, 'date' | 'startMin' | 'endMin'>[],
  sessions: readonly Pick<FocusSession, 'date' | 'focusSec'>[],
  today: ISODate,
): GoalStats {
  const inRange = (d: ISODate) => d >= goal.startDate && d <= goal.endDate;

  const doneMin = sessions
    .filter((s) => inRange(s.date) && s.date <= today)
    .reduce((sum, s) => sum + s.focusSec / 60, 0);

  let scheduledToDateMin = 0;
  let scheduledTotalMin = 0;
  for (const t of dayTasks) {
    if (!inRange(t.date)) continue;
    const len = t.endMin - t.startMin;
    scheduledTotalMin += len;
    if (t.date <= today) scheduledToDateMin += len;
  }

  const nothingScheduled = scheduledTotalMin === 0;
  const expectedMin = nothingScheduled
    ? goal.targetMin * calendarFraction(goal, today)
    : (goal.targetMin * scheduledToDateMin) / scheduledTotalMin;

  const plannedRemainingMin = scheduledTotalMin - scheduledToDateMin;
  const projectedMin = doneMin + plannedRemainingMin;

  return {
    doneMin,
    targetMin: goal.targetMin,
    scheduledToDateMin,
    scheduledTotalMin,
    expectedMin,
    aheadBehindMin: doneMin - expectedMin,
    plannedRemainingMin,
    projectedMin,
    nothingScheduled,
    shortfallMin: Math.max(0, goal.targetMin - projectedMin),
  };
}

/** Days elapsed (including today) / total days, clamped to 0..1. */
function calendarFraction(goal: Goal, today: ISODate): number {
  const start = parseISO(goal.startDate);
  const totalDays = differenceInCalendarDays(parseISO(goal.endDate), start) + 1;
  const elapsed = differenceInCalendarDays(parseISO(today), start) + 1;
  return Math.min(Math.max(elapsed, 0), totalDays) / totalDays;
}
