import { addDays, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { totalsByLabel } from '../../domain/labelTotals';
import { formatDuration, toISODate } from '../../domain/time';
import type { Goal, ISODate, Label } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { formatDateRange, goalTiming, paceText, useGoalStats } from '../../ui/useGoalStats';
import { useToday } from '../../ui/useToday';
import type { ChartRow } from './WeekChart';

const WeekChart = lazy(() => import('./WeekChart'));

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
      <TodaySummary today={today} />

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

      <h2>Last 7 days</h2>
      <WeekSummary today={today} labelsById={labels.byId} />
    </section>
  );
}

/** FR-9.1: today's focus vs scheduled. */
function TodaySummary({ today }: { today: ISODate }) {
  const data = useLiveQuery(async () => {
    const tasks = await repos.days.listTasks(today);
    const totals = await repos.focus.totalsForDate(today);
    return {
      scheduledMin: tasks.reduce((s, t) => s + t.endMin - t.startMin, 0),
      focusMin: Object.values(totals).reduce((s, sec) => s + sec, 0) / 60,
    };
  }, [today]);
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

/** FR-9 metrics for one active goal, with the FR-9.3 shortfall warning and FR-9.4/9.5 notes. */
function GoalCard({ goal, label, today }: { goal: Goal; label?: Label; today: ISODate }) {
  const s = useGoalStats(goal, today);
  if (!s) return null;
  const pct = Math.round((s.doneMin / goal.targetMin) * 100);
  const pace = paceText(goal, s, today);

  return (
    <article className="card" style={{ borderLeftColor: label?.color }}>
      <header className="card-header">
        <strong>{label?.name ?? 'Unknown label'}</strong>
        <span className="muted">{formatDateRange(goal)}</span>
      </header>
      <p>
        {formatDuration(s.doneMin)} of {formatDuration(goal.targetMin)} ({pct}%) ·{' '}
        <span className={`pace ${pace.tone}`}>{pace.text}</span>
      </p>
      <Progress pct={pct} color={label?.color} />

      <dl className="metrics">
        <dt>Expected by today</dt>
        <dd>{formatDuration(s.expectedMin)}</dd>
        <dt>Planned remaining</dt>
        <dd>{formatDuration(s.plannedRemainingMin)}</dd>
        <dt>Projected total</dt>
        <dd>{formatDuration(s.projectedMin)}</dd>
      </dl>

      {s.nothingScheduled && (
        <p className="warning">Nothing scheduled for this goal. Expected time is spread evenly over the days.</p>
      )}
      {/* FR-9.5: explain a morning "behind" caused by today's block counting in full. */}
      {!s.nothingScheduled && s.scheduledTodayMin > 0 && s.aheadBehindMin < 0 && (
        <p className="muted small">Includes today's {formatDuration(s.scheduledTodayMin)} of scheduled time.</p>
      )}
      {s.shortfallMin > 0 && <p className="warning">Plan falls short by {formatDuration(s.shortfallMin)}.</p>}
    </article>
  );
}

/** FR-9.2: per-label focus vs scheduled for the 7 days ending today. */
function WeekSummary({ today, labelsById }: { today: ISODate; labelsById: Map<string, Label> }) {
  const from = toISODate(addDays(parseISO(today), -6));
  const totals = useLiveQuery(async () => {
    const tasks = await repos.days.listTasksBetween(from, today);
    const sessions = await repos.focus.listForTasks(tasks.map((t) => t.id));
    return totalsByLabel(tasks, sessions);
  }, [from, today]);
  if (!totals) return null;
  if (totals.length === 0) return <p className="placeholder">No tasks in the last 7 days.</p>;

  const rows: ChartRow[] = totals.map((t) => ({
    name: labelsById.get(t.labelId)?.name ?? 'Unknown',
    color: labelsById.get(t.labelId)?.color ?? '#9ca3af',
    focusH: round1(t.focusMin / 60),
    scheduledH: round1(t.scheduledMin / 60),
  }));

  return (
    <>
      <Suspense fallback={<div className="chart" />}>
        <WeekChart rows={rows} />
      </Suspense>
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
              <td>{labelsById.get(t.labelId)?.name ?? 'Unknown'}</td>
              <td>{formatDuration(t.focusMin)}</td>
              <td>{formatDuration(t.scheduledMin)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Progress({ pct, color }: { pct: number; color?: string }) {
  return (
    <span className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(pct, 100)}>
      <span style={{ width: `${Math.min(pct, 100)}%`, background: color }} />
    </span>
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;
