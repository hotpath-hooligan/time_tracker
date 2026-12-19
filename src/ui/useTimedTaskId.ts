import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '../db/repositories';

/** The task a focus or break is running on, if any. */
export function useTimedTaskId(): string | undefined {
  return useLiveQuery(async () => {
    const t = await repos.activeTimer.get();
    return t && t.phase !== 'ready' ? t.dayTaskId : undefined;
  }, []);
}
