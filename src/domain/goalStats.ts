import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { DayTask, FocusSession, Goal, ISODate } from './types';

export interface GoalStats {
  doneMin: number;
  targetMin: number;
  scheduledToDateMin: number;
  scheduledTotalMin: number;
  scheduledTodayMin: number; // FR-9.5: today's block counts in full toward expected
  expectedMin: number;
  aheadBehindMin: number; // positive = ahead
  plannedRemainingMin: number; // scheduled from tomorrow to the end date
  todayRemainingMin: number; // today's scheduled time not yet focused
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

  let doneMin = 0;
  let doneTodayMin = 0;
  for (const s of sessions) {
    if (!inRange(s.date) || s.date > today) continue;
    doneMin += s.focusSec / 60;
    if (s.date === today) doneTodayMin += s.focusSec / 60;
  }

  let scheduledToDateMin = 0;
  let scheduledTotalMin = 0;
  let scheduledTodayMin = 0;
  for (const t of dayTasks) {
    if (!inRange(t.date)) continue;
    const len = t.endMin - t.startMin;
    scheduledTotalMin += len;
    if (t.date <= today) scheduledToDateMin += len;
    if (t.date === today) scheduledTodayMin += len;
  }

  const nothingScheduled = scheduledTotalMin === 0;
  const expectedMin = nothingScheduled
    ? goal.targetMin * calendarFraction(goal, today)
    : (goal.targetMin * scheduledToDateMin) / scheduledTotalMin;

  const plannedRemainingMin = scheduledTotalMin - scheduledToDateMin;
  // Today's block may still be in progress, so its unfinished part still counts toward the plan.
  const todayRemainingMin = Math.max(0, scheduledTodayMin - doneTodayMin);
  const projectedMin = doneMin + todayRemainingMin + plannedRemainingMin;

  return {
    doneMin,
    targetMin: goal.targetMin,
    scheduledToDateMin,
    scheduledTotalMin,
    scheduledTodayMin,
    expectedMin,
    aheadBehindMin: doneMin - expectedMin,
    plannedRemainingMin,
    todayRemainingMin,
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
