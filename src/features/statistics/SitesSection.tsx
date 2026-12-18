import { useEffect, useState } from 'react';
import { atMinute, dailyAppMinutes, usageDates, usageRows, type UsageRow } from '../../domain/appUse';
import type { ISODate } from '../../domain/types';
import { getBrowserUse } from '../../platform';
import { siteSessions } from '../../platform/browserUse';
import { MAX_USAGE_ROWS, UsageCard } from './AppsSection';

/**
 * FR-15.4: time on sites in this computer's browser, when the extension is there. It keeps its
 * own days, so they're read from it each time.
 */
export function SitesSection({ today }: { today: ISODate }) {
  const browserUse = getBrowserUse();
  const [rows, setRows] = useState<{ today: ISODate; rows: UsageRow[] } | null>(null);

  useEffect(() => {
    if (!browserUse) return;
    let live = true;
    const load = async () => {
      if (!(await browserUse.hello())) return;
      const dates = usageDates(today);
      const { spans } = await browserUse.usage(atMinute(dates[0], 0), Date.now());
      const daily = dailyAppMinutes(siteSessions(spans), dates);
      const byDate = new Map(dates.map((d) => [d, Object.fromEntries(daily.get(d) ?? [])]));
      if (live) setRows({ today, rows: usageRows(byDate, today, {}, null, MAX_USAGE_ROWS) });
    };
    load().catch((err) => console.error(err));
    return () => {
      live = false;
    };
  }, [browserUse, today]);

  if (!rows || rows.today !== today) return null;
  return <UsageCard title="Sites" rows={rows.rows} />;
}
