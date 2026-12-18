import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { repos } from '../../db/repositories';
import { shiftDate } from '../../domain/focusHistory';
import { findSleep, nightWindow, suggestSleep, type ScreenEvent, type SleepSuggestion } from '../../domain/sleep';
import type { ISODate } from '../../domain/types';
import { getPhoneUse } from '../../platform';

export type SleepState =
  /** Not on Android, sleep not tracked, or still reading. */
  | { status: 'none' }
  /** FR-13.6: usage access is off. */
  | { status: 'needsAccess' }
  /** Null when no sleep was found, or it's already filled in. */
  | { status: 'found'; sleep: SleepSuggestion | null };

type Read = { date: ISODate; at: number; events: ScreenEvent[] } | { date: ISODate; needsAccess: true };

/**
 * FR-13.5: the sleep of the night that ended on `date`, from when the phone was locked, when the
 * user tracks sleep (FR-14.2). The phone is read again when the app comes back to the front, e.g.
 * from turning on usage access.
 */
export function useSleepSuggestion(date: ISODate, enabled: boolean): SleepState {
  const phoneUse = enabled ? getPhoneUse() : null;
  const [read, setRead] = useState<Read | null>(null);

  useEffect(() => {
    if (!phoneUse) return;
    let live = true;
    const load = async () => {
      try {
        if (!(await phoneUse.isAllowed())) {
          if (live) setRead({ date, needsAccess: true });
          return;
        }
        const window = nightWindow(date);
        const at = Date.now();
        const events = await phoneUse.screenEvents(window.from, Math.min(window.to, at));
        if (live) setRead({ date, at, events });
      } catch (err) {
        // An older app build without the plugin, say: no suggestion, and the rest still works.
        console.error(err);
      }
    };
    void load();
    const onShow = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [date, phoneUse]);

  const sleep = useMemo(
    () => (read && read.date === date && 'events' in read ? findSleep(read.events, nightWindow(date), read.at) : null),
    [read, date],
  );
  // The night is on this day and the evening before: tasks on either cover part of it.
  const tasks = useLiveQuery(() => repos.days.listTasksBetween(shiftDate(date, -1), date), [date]);

  if (!phoneUse || !read || read.date !== date || !tasks) return { status: 'none' };
  if ('needsAccess' in read) return { status: 'needsAccess' };
  return { status: 'found', sleep: suggestSleep(sleep, date, tasks) };
}
