import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { repos } from '../db/repositories';
import { goalLabelIds } from '../domain/goals';
import { computeGoalStats, goalTargetMin, type GoalStats } from '../domain/goalStats';
import { formatDuration } from '../domain/time';
import type { Goal, ISODate } from '../domain/types';
import { completedText } from './common';
import { useNowMin } from './useNowMin';

/**
 * Live stats for one goal (FR-9). Recomputes when tasks, sessions, the goal or its checklist change, and as
 * the day goes on, since today's blocks count once they end (FR-9.5).
 */
export function useGoalStats(goal: Goal, today: ISODate): GoalStats | undefined {
  const nowMin = useNowMin();
  const labelIds = goalLabelIds(goal);
  const data = useLiveQuery(async () => {
    const { startDate, endDate } = goal;
    const [tasks, sessions, items] = await Promise.all([
      Promise.all(labelIds.map((id) => repos.goals.listDayTasksForLabel(id, startDate, endDate))),
      Promise.all(labelIds.map((id) => repos.focus.listForLabel(id, startDate, endDate))),
      repos.todos.listItems(goal.id),
    ]);
    return { tasks: tasks.flat(), sessions: sessions.flat(), items };
  }, [goal.id, labelIds.join('\n'), goal.startDate, goal.endDate]);
  return useMemo(
    () =>
      data ? computeGoalStats(goal, goalTargetMin(goal, data.items), data.tasks, data.sessions, today, nowMin) : undefined,
    [data, goal, today, nowMin],
  );
}

export type GoalTiming = 'upcoming' | 'active' | 'ended' | 'completed';

export function goalTiming(goal: Goal, today: ISODate): GoalTiming {
  if (goal.completedOn !== undefined) return 'completed';
  if (today < goal.startDate) return 'upcoming';
  if (today > goal.endDate) return 'ended';
  return 'active';
}

export function formatDateRange(goal: Goal): string {
  const start = parseISO(goal.startDate);
  const end = parseISO(goal.endDate);
  const sameYear = start.getFullYear() === end.getFullYear();
  return `${format(start, sameYear ? 'd MMM' : 'd MMM yyyy')} – ${format(end, 'd MMM yyyy')}`;
}

/** "4h of 10h (40%)" and its percentage, or that the checklist has yet to give a target (FR-8.2). */
export function goalProgress({ doneMin, targetMin }: GoalStats): { text: string; pct: number } {
  if (targetMin === 0) return { text: 'No checklist yet', pct: 0 };
  const pct = Math.round((doneMin / targetMin) * 100);
  return { text: `${formatDuration(doneMin)} of ${formatDuration(targetMin)} (${pct}%)`, pct };
}

/** One-line summary: "1h 20m behind", "30m ahead", "On track", or a timing note. null with no target to compare to. */
export function paceText(
  goal: Goal,
  stats: GoalStats,
  today: ISODate,
): { text: string; tone: 'ok' | 'bad' | 'muted' } | null {
  if (goal.completedOn !== undefined) return { text: completedText(goal.completedOn), tone: 'ok' };
  const timing = goalTiming(goal, today);
  if (timing === 'upcoming') return { text: `Starts ${format(parseISO(goal.startDate), 'd MMM')}`, tone: 'muted' };
  if (stats.targetMin === 0) return null;
  if (timing === 'ended') {
    return stats.doneMin >= stats.targetMin
      ? { text: 'Goal reached', tone: 'ok' }
      : { text: `Ended ${formatDuration(stats.targetMin - stats.doneMin)} short`, tone: 'bad' };
  }
  const diff = Math.round(stats.aheadBehindMin);
  if (diff === 0) return { text: 'On track', tone: 'ok' };
  return diff > 0
    ? { text: `${formatDuration(diff)} ahead`, tone: 'ok' }
    : { text: `${formatDuration(-diff)} behind`, tone: 'bad' };
}
