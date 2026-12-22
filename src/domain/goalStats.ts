import { differenceInCalendarDays, parseISO } from 'date-fns';
import { leafItems } from './checklist';
import type { DayTask, FocusSession, Goal, ISODate, TodoItem } from './types';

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
 * FR-8.2: a goal's target is the total of its checklist, ticked or not. An objective with
 * sub-objectives counts as theirs, not its own. A goal from before items had hours keeps its own
 * target until every item has them. 0 when there is nothing to go by.
 */
export function goalTargetMin(
  goal: Pick<Goal, 'targetMin'>,
  all: readonly (Pick<TodoItem, 'durationMin'> & Partial<Pick<TodoItem, 'id' | 'parentId'>>)[],
): number {
  const items = leafItems(all);
  const total = items.reduce((sum, i) => sum + (i.durationMin ?? 0), 0);
  const allSet = items.length > 0 && items.every((i) => i.durationMin !== undefined);
  return allSet ? total : (goal.targetMin ?? total);
}

/**
 * FR-9. `targetMin` comes from goalTargetMin. `dayTasks` must be the goal's own (FR-8.3), and
 * `sessions` those of its tasks. `nowMin` is the
 * time of day, in minutes since midnight: a block of today counts toward "expected" only once it
 * has ended (FR-9.5).
 * A completed goal stops counting after the day it was completed (FR-8.6).
 */
export function computeGoalStats(
  goal: Pick<Goal, 'startDate' | 'endDate' | 'completedOn'>,
  targetMin: number,
  dayTasks: readonly Pick<DayTask, 'date' | 'startMin' | 'endMin'>[],
  sessions: readonly Pick<FocusSession, 'date' | 'focusSec'>[],
  today: ISODate,
  nowMin: number,
): GoalStats {
  const inRange = (d: ISODate) => d >= goal.startDate && d <= goal.endDate;
  const lastDay = goal.completedOn !== undefined && goal.completedOn < today ? goal.completedOn : today;

  let doneMin = 0;
  for (const s of sessions) {
    if (inRange(s.date) && s.date <= lastDay) doneMin += s.focusSec / 60;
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
    ? targetMin * calendarFraction(goal, today)
    : (targetMin * scheduledToDateMin) / scheduledTotalMin;

  return {
    doneMin,
    targetMin,
    scheduledToDateMin,
    scheduledTotalMin,
    expectedMin,
    aheadBehindMin: doneMin - expectedMin,
    nothingScheduled,
  };
}

/** Share of the goal's range that has passed, in full days: today counts only once it is over (FR-9.4). 0..1. */
function calendarFraction(goal: Pick<Goal, 'startDate' | 'endDate'>, today: ISODate): number {
  const start = parseISO(goal.startDate);
  const totalDays = differenceInCalendarDays(parseISO(goal.endDate), start) + 1;
  const elapsed = differenceInCalendarDays(parseISO(today), start);
  return Math.min(Math.max(elapsed, 0), totalDays) / totalDays;
}

