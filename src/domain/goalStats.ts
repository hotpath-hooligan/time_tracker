import { differenceInCalendarDays, parseISO } from 'date-fns';
import { MINUTES_PER_DAY } from './time';
import type { DayTask, FocusSession, Goal, ISODate } from './types';

export interface GoalStats {
  doneMin: number;
  targetMin: number;
  scheduledToDateMin: number; // FR-9.5: blocks that have ended by now
  scheduledTotalMin: number;
  expectedMin: number;
  aheadBehindMin: number; // positive = ahead
  plannedRemainingMin: number; // scheduled from tomorrow to the end date
  todayRemainingMin: number; // today's scheduled time not yet focused
  projectedMin: number;
  nothingScheduled: boolean; // FR-9.4: fallback to calendar-day pace was used
  shortfallMin: number; // FR-9.3: > 0 when the plan can't reach the target
  /**
   * FR-9.3: days left to make up a shortfall. The days from today to the end date that have
   * this label scheduled, leaving out today if its blocks are already done. If none are
   * scheduled, the calendar days from today to the end date.
   */
  daysLeft: number;
  /** FR-9.3: extra minutes a day over `daysLeft` that close the shortfall. 0 when there is none. */
  extraPerDayMin: number;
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
    if (t.date < today || (t.date === today && t.endMin <= nowMin)) scheduledToDateMin += len;
    if (t.date === today) scheduledTodayMin += len;
  }

  const nothingScheduled = scheduledTotalMin === 0;
  const expectedMin = nothingScheduled
    ? goal.targetMin * calendarFraction(goal, today, nowMin)
    : (goal.targetMin * scheduledToDateMin) / scheduledTotalMin;

  // Projection: today's block may still be in progress, so its unfinished part counts toward the plan.
  let plannedRemainingMin = 0;
  for (const t of dayTasks) {
    if (inRange(t.date) && t.date > today) plannedRemainingMin += t.endMin - t.startMin;
  }
  const todayRemainingMin = Math.max(0, scheduledTodayMin - doneTodayMin);
  const projectedMin = doneMin + todayRemainingMin + plannedRemainingMin;
  const shortfallMin = Math.max(0, goal.targetMin - projectedMin);

  // Days left to make up a shortfall.
  const plannedDays = new Set<ISODate>();
  for (const t of dayTasks) {
    if (inRange(t.date) && t.date >= today) plannedDays.add(t.date);
  }
  if (scheduledTodayMin > 0 && todayRemainingMin === 0) plannedDays.delete(today);
  const daysLeft = plannedDays.size > 0 ? plannedDays.size : calendarDaysLeft(goal, today);

  return {
    doneMin,
    targetMin: goal.targetMin,
    scheduledToDateMin,
    scheduledTotalMin,
    expectedMin,
    aheadBehindMin: doneMin - expectedMin,
    plannedRemainingMin,
    todayRemainingMin,
    projectedMin,
    nothingScheduled,
    shortfallMin,
    daysLeft,
    extraPerDayMin: daysLeft > 0 ? shortfallMin / daysLeft : 0,
  };
}

/** Share of the goal's range that has passed by now, counting today by the time of day. 0..1. */
function calendarFraction(goal: Goal, today: ISODate, nowMin: number): number {
  const start = parseISO(goal.startDate);
  const totalDays = differenceInCalendarDays(parseISO(goal.endDate), start) + 1;
  const elapsed = differenceInCalendarDays(parseISO(today), start) + nowMin / MINUTES_PER_DAY;
  return Math.min(Math.max(elapsed, 0), totalDays) / totalDays;
}

/** Calendar days from today (or the start, if later) to the end date, inclusive. 0 after the end. */
function calendarDaysLeft(goal: Goal, today: ISODate): number {
  const from = today > goal.startDate ? today : goal.startDate;
  return Math.max(0, differenceInCalendarDays(parseISO(goal.endDate), parseISO(from)) + 1);
}
