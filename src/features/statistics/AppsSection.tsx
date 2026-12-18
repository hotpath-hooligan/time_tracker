import { useEffect, useState } from 'react';
import { appSessions, atMinute, dailyAppMinutes } from '../../domain/appUse';
import { focusSummary, shiftDate } from '../../domain/focusHistory';
import { formatDuration } from '../../domain/time';
import type { ISODate } from '../../domain/types';
import { getPhoneUse } from '../../platform';
import { APP_DAYS_KEPT, loadAppDays, saveAppDays } from '../../platform/appDays';
import { getPhoneTracking, trackedApps } from '../../platform/phoneTracking';
import { Sparkline } from './FocusHistory';

/** Days shown, today last. Also enough for the 7-day average. */
const DAYS = 14;
/** At most this many apps, most used first. */
const MAX_APPS = 10;

interface AppRow {
  id: string;
  name: string;
  todayMin: number;
  average7Min: number;
  /** Minutes on each of the last 14 days, today last. */
  last14: number[];
}

/**
 * FR-14.4: each app's minutes on each of the last 14 days. Finished days come from what this
 * phone kept (platform/appDays), the rest from Android, which also fills in what was kept.
 */
async function readAppDays(today: ISODate): Promise<{ names: Record<string, string>; byDate: Map<ISODate, Record<string, number>> }> {
  const phoneUse = getPhoneUse();
  const kept = loadAppDays();
  const dates = Array.from({ length: DAYS }, (_, i) => shiftDate(today, i - DAYS + 1));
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
  const [rows, setRows] = useState<{ today: ISODate; rows: AppRow[] } | null>(null);

  useEffect(() => {
    const only = trackedApps(tracking);
    if (!enabled || only === 'off') return;
    let live = true;
    readAppDays(today).then(
      ({ names, byDate }) => {
        const dates = Array.from({ length: DAYS }, (_, i) => shiftDate(today, i - DAYS + 1));
        const ids = new Set(dates.flatMap((d) => Object.keys(byDate.get(d) ?? {})));
        const shown = [...ids].filter((id) => only === null || only.includes(id));
        const result = shown
          .map((id) => {
            const days = dates.map((date) => ({ date, focusSec: (byDate.get(date)?.[id] ?? 0) * 60 }));
            const summary = focusSummary(days, today);
            return {
              id,
              name: names[id] ?? id,
              todayMin: summary.todayMin,
              average7Min: summary.average7Min,
              last14: days.map((d) => d.focusSec / 60),
            };
          })
          .filter((r) => r.last14.some((m) => m >= 1))
          .sort((a, b) => b.average7Min - a.average7Min || b.todayMin - a.todayMin)
          .slice(0, MAX_APPS);
        if (live) setRows({ today, rows: result });
      },
      (err) => console.error(err),
    );
    return () => {
      live = false;
    };
  }, [enabled, today, tracking]);

  if (!enabled || !rows || rows.today !== today || rows.rows.length === 0) return null;
  return (
    <>
      <h2>Apps</h2>
      <div className="card apps-card">
        <div className="app-row app-head" aria-hidden>
          <span />
          <span>Today</span>
          <span>7-day avg</span>
          <span />
        </div>
        {rows.rows.map((r) => (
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
