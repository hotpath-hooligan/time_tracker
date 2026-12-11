import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { repos } from '../db/repositories';
import { computeGoalStats, type GoalStats } from '../domain/goalStats';
import { formatDuration } from '../domain/time';
import type { Goal, ISODate } from '../domain/types';
import { useNowMin } from './useNowMin';

/**
 * Live stats for one goal (FR-9). Recomputes when tasks, sessions or the goal change, and as
 * the day goes on, since today's blocks count once they end (FR-9.5).
 */
export function useGoalStats(goal: Goal, today: ISODate): GoalStats | undefined {
  const nowMin = useNowMin();
  const data = useLiveQuery(async () => {
    const tasks = await repos.goals.listDayTasksForLabel(goal.labelId, goal.startDate, goal.endDate);
    const sessions = await repos.focus.listForLabel(goal.labelId, goal.startDate, goal.endDate);
    return { tasks, sessions };
  }, [goal.labelId, goal.startDate, goal.endDate]);
  return useMemo(
    () => (data ? computeGoalStats(goal, data.tasks, data.sessions, today, nowMin) : undefined),
    [data, goal, today, nowMin],
  );
}

export type GoalTiming = 'upcoming' | 'active' | 'ended';

export function goalTiming(goal: Goal, today: ISODate): GoalTiming {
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

/** One-line summary: "1h 20m behind", "30m ahead", "On track", or a timing note. */
export function paceText(goal: Goal, stats: GoalStats, today: ISODate): { text: string; tone: 'ok' | 'bad' | 'muted' } {
  const timing = goalTiming(goal, today);
  if (timing === 'upcoming') return { text: `Starts ${format(parseISO(goal.startDate), 'd MMM')}`, tone: 'muted' };
  if (timing === 'ended') {
    return stats.doneMin >= goal.targetMin
      ? { text: 'Goal reached', tone: 'ok' }
      : { text: `Ended ${formatDuration(goal.targetMin - stats.doneMin)} short`, tone: 'bad' };
  }
  const diff = Math.round(stats.aheadBehindMin);
  if (diff === 0) return { text: 'On track', tone: 'ok' };
  return diff > 0
    ? { text: `${formatDuration(diff)} ahead`, tone: 'ok' }
    : { text: `${formatDuration(-diff)} behind`, tone: 'bad' };
}
