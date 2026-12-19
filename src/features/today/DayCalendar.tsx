import { addDays, addMonths, parseISO, startOfMonth } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { repos } from '../../db/repositories';
import { accountedByDay } from '../../domain/accounted';
import { toISODate } from '../../domain/time';
import type { ISODate } from '../../domain/types';
import { DatePickerSheet } from '../../ui/DatePicker';
import { useNowMin } from '../../ui/useNowMin';

interface Props {
  value: ISODate;
  today: ISODate;
  /** The task the timer is running on, if any: it counts as done. */
  timedTaskId?: string;
  onPick: (date: ISODate) => void;
  onClose: () => void;
}

/** FR-13.8: picks a day to show, with a ring on each for how much of it is accounted for. */
export function DayCalendar({ value, today, timedTaskId, onPick, onClose }: Props) {
  const [month, setMonth] = useState(() => parseISO(value));
  const nowMin = useNowMin();

  // The months either side too, so their rings are there as they slide in. A month shows up to 6
  // days of the one before it, and 14 of the one after.
  const from = toISODate(addDays(startOfMonth(addMonths(month, -1)), -6));
  const end = toISODate(addDays(startOfMonth(addMonths(month, 2)), 13));
  const to = end < today ? end : today;
  const data = useLiveQuery(async () => {
    const tasks = await repos.days.listTasksBetween(from, to);
    return { tasks, sessions: await repos.focus.listForTasks(tasks.map((t) => t.id)) };
  }, [from, to]);
  const rings = useMemo(
    () => data && accountedByDay({ ...data, today, nowMin, timedTaskId }),
    [data, today, nowMin, timedTaskId],
  );

  return (
    <DatePickerSheet
      title="Choose a day"
      value={value}
      rings={rings}
      onMonthChange={setMonth}
      onPick={onPick}
      onClose={onClose}
    />
  );
}
