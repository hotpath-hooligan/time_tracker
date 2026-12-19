import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { repos } from '../db/repositories';
import { labelRecords, type LabelRecord } from '../domain/labelRecords';
import type { ISODate } from '../domain/types';
import { useTimedTaskId } from './useTimedTaskId';

/** Before any day there could be. */
const START = '0000-01-01';

/**
 * Live records (FR-9.12 to FR-9.14) by label id, of one label with `labelId`. undefined while loading.
 * A label with nothing done yet isn't in it, nor is a system label.
 */
export function useLabelRecords(today: ISODate, labelId?: string): Map<string, LabelRecord> | undefined {
  const timedTaskId = useTimedTaskId();
  const data = useLiveQuery(async () => {
    const [tasks, sessions] = await Promise.all(
      labelId === undefined
        ? [repos.days.listTasksBetween(START, today), repos.focus.listBetween(START, today)]
        : [repos.days.listForLabel(labelId, START, today), repos.focus.listForLabel(labelId, START, today)],
    );
    return { tasks, sessions };
  }, [today, labelId]);
  return useMemo(() => data && labelRecords({ ...data, today, timedTaskId }), [data, today, timedTaskId]);
}
