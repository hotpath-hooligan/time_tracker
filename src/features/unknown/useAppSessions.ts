import { useEffect, useState } from 'react';
import { appSessions, atMinute, type AppSession } from '../../domain/appUse';
import type { ISODate } from '../../domain/types';
import { getPhoneUse } from '../../platform';
import { trackedApps, type PhoneTracking } from '../../platform/phoneTracking';

export interface DayApps {
  sessions: AppSession[];
  /** Each app's name, by id. */
  names: Record<string, string>;
}

/**
 * FR-14.3: when the tracked apps (FR-14.2) were on screen on `date`. Null when apps aren't
 * tracked, or until they're read. Read again when the app comes back to the front.
 */
export function useAppSessions(date: ISODate, tracking: PhoneTracking): DayApps | null {
  const phoneUse = getPhoneUse();
  const [read, setRead] = useState<{ date: ISODate; tracking: PhoneTracking; value: DayApps } | null>(null);

  useEffect(() => {
    const apps = trackedApps(tracking);
    if (!phoneUse || apps === 'off') return;
    let live = true;
    const load = async () => {
      try {
        const from = atMinute(date, 0);
        const to = Math.min(atMinute(date, 1440), Date.now());
        if (to <= from) return;
        const { events, names } = await phoneUse.appEvents(from, to, apps);
        if (live) setRead({ date, tracking, value: { sessions: appSessions(events, from, to), names } });
      } catch (err) {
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
  }, [date, tracking, phoneUse]);

  if (!read || read.date !== date || read.tracking !== tracking || trackedApps(tracking) === 'off') return null;
  return read.value;
}
