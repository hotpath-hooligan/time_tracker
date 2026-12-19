import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { repos } from '../../db/repositories';
import { shiftPeriod, type Period } from '../../domain/period';
import { periodStats, type PeriodStats } from '../../domain/periodStats';
import type { ISODate } from '../../domain/types';
import { useNowMin } from '../../ui/useNowMin';
import { useTimedTaskId } from '../../ui/useTimedTaskId';

export interface LoadedStats extends PeriodStats {
  /** The period these are for: the one before, until a newly chosen one has loaded. */
  period: Period;
  /** The first day with anything on it. */
  since: ISODate;
}

/** Live figures for a period, of one label with `labelId`. undefined while loading, null with nothing recorded yet. */
export function usePeriodStats(period: Period, today: ISODate, labelId?: string): LoadedStats | null | undefined {
  const nowMin = useNowMin(period.to >= today);
  const timedTaskId = useTimedTaskId();
  const data = useLiveQuery(async () => {
    const from = shiftPeriod(period, -1).from;
    const to = period.to < today ? period.to : today;
    const [since, tasks, sessions] = await Promise.all([
      repos.days.firstDate(),
      repos.days.listTasksBetween(from, to),
      labelId === undefined ? repos.focus.listBetween(from, to) : repos.focus.listForLabel(labelId, from, to),
    ]);
    return { period, since, sessions, tasks: labelId === undefined ? tasks : tasks.filter((t) => t.labelId === labelId) };
  }, [period, today, labelId]);

  return useMemo(() => {
    if (!data) return undefined;
    const { since } = data;
    if (since === undefined || since > today) return null;
    return { ...periodStats({ ...data, since, today, nowMin, timedTaskId }), period: data.period, since };
  }, [data, today, nowMin, timedTaskId]);
}
