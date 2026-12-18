import { useEffect, useState } from 'react';
import { appSessions, atMinute, dailyAppMinutes, usageDates, usageRows, type UsageRow } from '../../domain/appUse';
import { shiftDate } from '../../domain/focusHistory';
import { formatDuration } from '../../domain/time';
import type { ISODate } from '../../domain/types';
import { getPhoneUse } from '../../platform';
import { APP_DAYS_KEPT, loadAppDays, saveAppDays } from '../../platform/appDays';
import { getPhoneTracking, trackedApps } from '../../platform/phoneTracking';
import { Sparkline } from './FocusHistory';

/** At most this many apps or sites, most used first. */
export const MAX_USAGE_ROWS = 10;

/**
 * FR-14.4: each app's minutes on each of the last 14 days. Finished days come from what this
 * phone kept (platform/appDays), the rest from Android, which also fills in what was kept.
 */
async function readAppDays(today: ISODate): Promise<{ names: Record<string, string>; byDate: Map<ISODate, Record<string, number>> }> {
  const phoneUse = getPhoneUse();
  const kept = loadAppDays();
  const dates = usageDates(today);
  const missing = dates.filter((d) => d === today || !kept.days[d]);
  const byDate = new Map<ISODate, Record<string, number>>(dates.filter((d) => kept.days[d]).map((d) => [d, kept.days[d]]));
  if (!phoneUse || missing.length === 0) return { names: kept.names, byDate };

  // Every app, so the days kept hold every app, whichever are tracked later.
  const from = atMinute(missing[0], 0);
  const to = Date.now();
  const { events, names, earliest } = await phoneUse.appEvents(from, to, null);
  const daily = dailyAppMinutes(appSessions(events, from, to), missing);
  for (const d of missing) {
    const minutes = Object.fromEntries([...(daily.get(d) ?? [])].map(([app, min]) => [app, Math.round(min)]));
    byDate.set(d, minutes);
    // A finished day Android still had from its start is kept. One it had only part of isn't.
    if (d < today && earliest !== null && earliest <= atMinute(d, 12 * 60)) kept.days[d] = minutes;
  }
  kept.names = { ...kept.names, ...names };
  saveAppDays(kept, shiftDate(today, -APP_DAYS_KEPT));
  return { names: kept.names, byDate };
}

/** FR-14.4: time in the tracked apps, on Android with Track apps on. */
export function AppsSection({ today }: { today: ISODate }) {
  const [tracking] = useState(getPhoneTracking);
  const apps = trackedApps(tracking);
  const enabled = !!getPhoneUse() && apps !== 'off';
  const [rows, setRows] = useState<{ today: ISODate; rows: UsageRow[] } | null>(null);

  useEffect(() => {
    const only = trackedApps(tracking);
    if (!enabled || only === 'off') return;
    let live = true;
    readAppDays(today).then(
      ({ names, byDate }) => {
        if (live) setRows({ today, rows: usageRows(byDate, today, names, only, MAX_USAGE_ROWS) });
      },
      (err) => console.error(err),
    );
    return () => {
      live = false;
    };
  }, [enabled, today, tracking]);

  if (!enabled || !rows || rows.today !== today) return null;
  return <UsageCard title="Apps" rows={rows.rows} />;
}

/** FR-14.4, FR-15.4: apps or sites, each with today, the 7-day average and the last 14 days. */
export function UsageCard({ title, rows }: { title: string; rows: UsageRow[] }) {
  if (rows.length === 0) return null;
  return (
    <>
      <h2>{title}</h2>
      <div className="card apps-card">
        <div className="app-row app-head" aria-hidden>
          <span />
          <span>Today</span>
          <span>7-day avg</span>
          <span />
        </div>
        {rows.map((r) => (
          <div key={r.id} className="app-row">
            <span className="app-name">{r.name}</span>
            <strong>{formatDuration(r.todayMin)}</strong>
            <span className="muted">{formatDuration(r.average7Min)}</span>
            <Sparkline minutes={r.last14} color="var(--accent)" />
          </div>
        ))}
      </div>
    </>
  );
}
