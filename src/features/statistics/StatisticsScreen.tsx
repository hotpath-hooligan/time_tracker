import { addDays, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { LazyBoundary } from '../../ui/LazyBoundary';
import { totalsByLabel } from '../../domain/labelTotals';
import { formatDuration, toISODate } from '../../domain/time';
import { dailyFocus, focusSummary, shiftDate, summaryStart } from '../../domain/focusHistory';
import { isTracked, type ISODate, type Label } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { goalTiming } from '../../ui/useGoalStats';
import { useToday } from '../../ui/useToday';
import { DailyFocus, LabelCard } from './FocusHistory';
import { GoalCard, Progress } from './GoalCard';
import { labelPath } from './paths';
import type { ChartRow } from './LabelChart';

const LabelChart = lazy(() => import('./LabelChart'));

export function StatisticsScreen() {
  const today = useToday();
  const labels = useLabels();
  const goals = useLiveQuery(() => repos.goals.list(), []);
  if (!labels || !goals) return null;

  const active = goals.filter((g) => goalTiming(g, today) === 'active').sort((a, b) => a.endDate.localeCompare(b.endDate));

  return (
    <section>
      <h1>Statistics</h1>

      <h2>Today</h2>
      <TodaySummary today={today} labelsById={labels.byId} />

      <h2>Goals</h2>
      {active.length === 0 ? (
        <p className="placeholder">
          No active goals. <Link to="/goals">Set a goal</Link> to see whether you're ahead or behind.
        </p>
      ) : (
        <div className="cards">
          {active.map((g) => (
            <GoalCard key={g.id} goal={g} label={labels.byId.get(g.labelId)} today={today} />
          ))}
        </div>
      )}

      <OtherLabels today={today} labels={labels.list} goalLabelIds={new Set(active.map((g) => g.labelId))} />

      <DailyFocus today={today} labelsById={labels.byId} title="Daily focus" color="var(--accent)" />

      <TimeByLabel today={today} labelsById={labels.byId} />
    </section>
  );
}

/**
 * FR-9.8: a card for each tracked label without an active goal, used in the last 14 days.
 * Most time this week first.
 */
function OtherLabels({ today, labels, goalLabelIds }: { today: ISODate; labels: Label[]; goalLabelIds: Set<string> }) {
  const fortnight = shiftDate(today, -13);
  const start = summaryStart(today) < fortnight ? summaryStart(today) : fortnight;
  const data = useLiveQuery(async () => {
    const sessions = await repos.focus.listBetween(start, today);
    const recentTasks = await repos.days.listTasksBetween(fortnight, today);
    const usedLabelIds = new Set([
      ...recentTasks.map((t) => t.labelId),
      ...sessions.filter((s) => s.date >= fortnight).map((s) => s.labelId),
    ]);
    return { sessions, usedLabelIds };
  }, [start, fortnight, today]);
  if (!data) return null;

  const cards = labels
    .filter((l) => isTracked(l) && !goalLabelIds.has(l.id) && data.usedLabelIds.has(l.id))
    .map((label) => {
      const sessions = data.sessions.filter((s) => s.labelId === label.id);
      return {
        label,
        summary: focusSummary(sessions, today),
        last14: dailyFocus(sessions, fortnight, today).map((d) => d.focusMin),
      };
    })
    .sort((a, b) => b.summary.thisWeekMin - a.summary.thisWeekMin || a.label.name.localeCompare(b.label.name));
  if (cards.length === 0) return null;

  return (
    <>
      <h2>Other labels</h2>
      <div className="cards">
        {cards.map((c) => (
          <LabelCard key={c.label.id} label={c.label} summary={c.summary} last14={c.last14} />
        ))}
      </div>
    </>
  );
}

/** FR-9.1: today's focus vs scheduled, tracked labels only (FR-2.6). */
function TodaySummary({ today, labelsById }: { today: ISODate; labelsById: Map<string, Label> }) {
  const data = useLiveQuery(async () => {
    const tasks = (await repos.days.listTasks(today)).filter((t) => isTracked(labelsById.get(t.labelId)));
    const totals = await repos.focus.totalsForDate(today);
    return {
      scheduledMin: tasks.reduce((s, t) => s + t.endMin - t.startMin, 0),
      focusMin: tasks.reduce((s, t) => s + (totals[t.id] ?? 0), 0) / 60,
    };
  }, [today, labelsById]);
  if (!data) return null;
  if (data.scheduledMin === 0) {
    return (
      <p className="placeholder">
        Nothing planned today. <Link to="/apply">Apply your routine</Link>.
      </p>
    );
  }
  const pct = Math.round((data.focusMin / data.scheduledMin) * 100);
  return (
    <div className="card">
      <div className="big-number">{pct}%</div>
      <p className="muted">
        {formatDuration(data.focusMin)} focused of {formatDuration(data.scheduledMin)} scheduled
      </p>
      <Progress pct={pct} />
    </div>
  );
}

const PERIODS = [
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '30', label: 'Last 30 days', days: 30 },
  { id: 'all', label: 'All time', days: null },
] as const;
type PeriodId = (typeof PERIODS)[number]['id'];

/**
 * FR-9.2: time spent per tracked label, with or without a goal, over a chosen period ending
 * today. Most-focused label first.
 */
function TimeByLabel({ today, labelsById }: { today: ISODate; labelsById: Map<string, Label> }) {
  const [periodId, setPeriodId] = useState<PeriodId>('7');
  const period = PERIODS.find((p) => p.id === periodId)!;
  // "All time" starts before any possible date; ISO dates compare as strings.
  const from = period.days === null ? '0000-01-01' : toISODate(addDays(parseISO(today), 1 - period.days));
  const totals = useLiveQuery(async () => {
    const tracked = (labelId: string) => isTracked(labelsById.get(labelId));
    const tasks = (await repos.days.listTasksBetween(from, today)).filter((t) => tracked(t.labelId));
    const sessions = await repos.focus.listForTasks(tasks.map((t) => t.id));
    return totalsByLabel(tasks, sessions).sort((a, b) => b.focusMin - a.focusMin || b.scheduledMin - a.scheduledMin);
  }, [from, today, labelsById]);

  const header = (
    <header className="screen-header">
      <h2>Time by label</h2>
      <select aria-label="Period" value={periodId} onChange={(e) => setPeriodId(e.target.value as PeriodId)}>
        {PERIODS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </header>
  );

  if (!totals) return header;
  if (totals.length === 0) {
    return (
      <>
        {header}
        <p className="placeholder">No tracked tasks in this period.</p>
      </>
    );
  }

  const rows: ChartRow[] = totals.map((t) => ({
    name: labelsById.get(t.labelId)?.name ?? 'Unknown',
    color: labelsById.get(t.labelId)?.color ?? '#9ca3af',
    focusH: round1(t.focusMin / 60),
    scheduledH: round1(t.scheduledMin / 60),
  }));
  const sum = (key: 'focusMin' | 'scheduledMin') => totals.reduce((s, t) => s + t[key], 0);

  return (
    <>
      {header}
      <LazyBoundary>
        <LabelChart rows={rows} period={period.label.toLowerCase()} />
      </LazyBoundary>
      {/* Same data as text, for screen readers and exact numbers. */}
      <table className="totals">
        <thead>
          <tr>
            <th>Label</th>
            <th>Focused</th>
            <th>Scheduled</th>
          </tr>
        </thead>
        <tbody>
          {totals.map((t) => (
            <tr key={t.labelId}>
              <td>
                <Link to={labelPath(t.labelId)}>{labelsById.get(t.labelId)?.name ?? 'Unknown'}</Link>
              </td>
              <td>{formatDuration(t.focusMin)}</td>
              <td>{formatDuration(t.scheduledMin)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            <th>{formatDuration(sum('focusMin'))}</th>
            <th>{formatDuration(sum('scheduledMin'))}</th>
          </tr>
        </tfoot>
      </table>
    </>
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;
