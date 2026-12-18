import { addDays, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { Fragment, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { totalsByLabel } from '../../domain/labelTotals';
import { formatDuration, toISODate } from '../../domain/time';
import { dailyFocus, focusSummary, shiftDate, summaryStart } from '../../domain/focusHistory';
import { isTracked, type ISODate, type Label } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { goalTiming } from '../../ui/useGoalStats';
import { useToday } from '../../ui/useToday';
import { AppsSection } from './AppsSection';
import { DailyFocus, LabelCard } from './FocusHistory';
import { GoalCard } from './GoalCard';
import { labelPath } from './paths';
import { SitesSection } from './SitesSection';

export function StatisticsScreen() {
  const today = useToday();
  const labels = useLabels();
  const goals = useLiveQuery(() => repos.goals.list(), []);
  if (!labels || !goals) return null;

  const active = goals.filter((g) => goalTiming(g, today) === 'active').sort((a, b) => a.endDate.localeCompare(b.endDate));

  return (
    <section>
      <h1>Statistics</h1>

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

      <DailyFocus today={today} title="Daily focus" color="var(--accent)" />

      <TimeByLabel today={today} labelsById={labels.byId} />

      <AppsSection today={today} />
      <SitesSection today={today} />
    </section>
  );
}

/**
 * FR-9.8: a card for each label without an active goal, used in the last 14 days.
 * Most time this week first.
 */
function OtherLabels({ today, labels, goalLabelIds }: { today: ISODate; labels: Label[]; goalLabelIds: Set<string> }) {
  const fortnight = shiftDate(today, -13);
  const start = summaryStart(today) < fortnight ? summaryStart(today) : fortnight;
  const data = useLiveQuery(async () => {
    const sessions = await repos.focus.listBetween(start, today);
    const recentTasks = await repos.days.listTasksBetween(fortnight, today);
    const usedLabelIds = new Set([
      ...recentTasks.filter((t) => isTracked(t)).map((t) => t.labelId),
      ...sessions.filter((s) => s.date >= fortnight).map((s) => s.labelId),
    ]);
    return { sessions, usedLabelIds };
  }, [start, fortnight, today]);
  if (!data) return null;

  const cards = labels
    .filter((l) => !goalLabelIds.has(l.id) && data.usedLabelIds.has(l.id))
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

const PERIODS = [
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '30', label: 'Last 30 days', days: 30 },
  { id: 'all', label: 'All time', days: null },
] as const;
type PeriodId = (typeof PERIODS)[number]['id'];

/**
 * FR-9.2: tracked time per label, with or without a goal, over a chosen period ending
 * today. Most-focused label first.
 */
function TimeByLabel({ today, labelsById }: { today: ISODate; labelsById: Map<string, Label> }) {
  const [periodId, setPeriodId] = useState<PeriodId>('7');
  const period = PERIODS.find((p) => p.id === periodId)!;
  // "All time" starts before any possible date; ISO dates compare as strings.
  const from = period.days === null ? '0000-01-01' : toISODate(addDays(parseISO(today), 1 - period.days));
  const totals = useLiveQuery(async () => {
    const tasks = (await repos.days.listTasksBetween(from, today)).filter((t) => isTracked(t));
    const sessions = await repos.focus.listForTasks(tasks.map((t) => t.id));
    return totalsByLabel(tasks, sessions);
  }, [from, today]);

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

  const sum = (key: 'focusMin' | 'scheduledMin') => totals.reduce((s, t) => s + t[key], 0);
  // Every bar is on one scale, so labels compare: focused over a track as long as what was scheduled.
  const scale = Math.max(1, ...totals.map((t) => Math.max(t.focusMin, t.scheduledMin)));
  const width = (min: number) => `${(min / scale) * 100}%`;

  return (
    <>
      {header}
      <div className="panel">
        <table className="totals">
          <thead>
            <tr>
              <th>Label</th>
              <th>Focused</th>
              <th>Scheduled</th>
            </tr>
          </thead>
          <tbody>
            {totals.map((t) => {
              const label = labelsById.get(t.labelId);
              return (
                <Fragment key={t.labelId}>
                  <tr>
                    <td>
                      <Link to={labelPath(t.labelId)}>{label?.name ?? 'Unknown'}</Link>
                    </td>
                    <td>{formatDuration(t.focusMin)}</td>
                    <td>{formatDuration(t.scheduledMin)}</td>
                  </tr>
                  <tr className="totals-bar" aria-hidden>
                    <td colSpan={3}>
                      <span className="bullet" style={{ '--c': label?.color ?? '#9ca3af' } as CSSProperties}>
                        <span className="bullet-scheduled" style={{ width: width(t.scheduledMin) }} />
                        <span className="bullet-focused" style={{ width: width(t.focusMin) }} />
                      </span>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{formatDuration(sum('focusMin'))}</td>
              <td>{formatDuration(sum('scheduledMin'))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
