import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '../db/repositories';
import { computeGoalStats, type GoalStats } from '../domain/goalStats';
import { formatDuration } from '../domain/time';
import type { Goal, ISODate } from '../domain/types';

/** Live stats for one goal (FR-9). Recomputes when tasks, sessions, or the goal change. */
export function useGoalStats(goal: Goal, today: ISODate): GoalStats | undefined {
  return useLiveQuery(async () => {
    const tasks = await repos.goals.listDayTasksForLabel(goal.labelId, goal.startDate, goal.endDate);
    const sessions = await repos.focus.listForLabel(goal.labelId, goal.startDate, goal.endDate);
    return computeGoalStats(goal, tasks, sessions, today);
  }, [goal.id, goal.labelId, goal.startDate, goal.endDate, goal.targetMin, today]);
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
