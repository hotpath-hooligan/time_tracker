import { useEffect, useState } from 'react';
import { atMinute } from '../../domain/appUse';
import type { ISODate } from '../../domain/types';
import { getBrowserUse } from '../../platform';
import { siteSessions } from '../../platform/browserUse';
import type { DayApps } from './useAppSessions';

/**
 * FR-15.3: when sites were in front of the user on `date`, from the browser extension, with each
 * site as an app. Null without the extension, or until it's read. Read again when the app comes
 * back to the front.
 */
export function useSiteSessions(date: ISODate): DayApps | null {
  const browserUse = getBrowserUse();
  const [read, setRead] = useState<{ date: ISODate; value: DayApps } | null>(null);

  useEffect(() => {
    if (!browserUse) return;
    let live = true;
    const load = async () => {
      try {
        const from = atMinute(date, 0);
        const to = Math.min(atMinute(date, 1440), Date.now());
        if (to <= from || !(await browserUse.hello())) return;
        const { spans } = await browserUse.usage(from, to);
        if (live) setRead({ date, value: { sessions: siteSessions(spans), names: {} } });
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
  }, [date, browserUse]);

  if (!read || read.date !== date) return null;
  return read.value;
}
