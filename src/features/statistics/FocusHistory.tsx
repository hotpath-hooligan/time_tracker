import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { LazyBoundary } from '../../ui/LazyBoundary';
import { dailyFocus, shiftDate, trailingAverage, type FocusSummary } from '../../domain/focusHistory';
import { formatDuration } from '../../domain/time';
import { isTracked, type FocusSession, type ISODate, type Label } from '../../domain/types';
import type { DailyRow } from './DailyChart';
import { labelPath } from './paths';

const DailyChart = lazy(() => import('./DailyChart'));

/** FR-9.8: today, yesterday, this week, last week and the 7-day average. */
export function FocusFigures({ summary }: { summary: FocusSummary }) {
  return (
    <dl className="figures">
      <div>
        <dt>Today</dt>
        <dd>{formatDuration(summary.todayMin)}</dd>
      </div>
      <div>
        <dt>Yesterday</dt>
        <dd>{formatDuration(summary.yesterdayMin)}</dd>
      </div>
      <div>
        <dt>This week</dt>
        <dd>{formatDuration(summary.thisWeekMin)}</dd>
      </div>
      <div>
        <dt>Last week</dt>
        <dd>{formatDuration(summary.lastWeekMin)}</dd>
      </div>
      <div>
        <dt>7-day average</dt>
        <dd>{formatDuration(summary.average7Min)}</dd>
      </div>
    </dl>
  );
}

/** A row of small bars, one per day, scaled to the busiest day. Decorative; the figures carry the numbers. */
export function Sparkline({ minutes, color }: { minutes: number[]; color: string }) {
  const max = Math.max(...minutes, 1);
  return (
    <span className="sparkline" aria-hidden>
      {minutes.map((m, i) => (
        <span key={i} style={{ height: `${Math.max(4, (m / max) * 100)}%`, background: m > 0 ? color : undefined }} />
      ))}
    </span>
  );
}

/** FR-9.8: a card for a tracked label without a goal. Opens the label's page. */
export function LabelCard({ label, summary, last14 }: { label: Label; summary: FocusSummary; last14: number[] }) {
  return (
    <Link className="card card-link" to={labelPath(label.id)} style={{ borderLeftColor: label.color }}>
      <header className="card-header">
        <strong>{label.name}</strong>
        <span className="muted">No target</span>
      </header>
      <p>
        Today <strong>{formatDuration(summary.todayMin)}</strong> · Yesterday {formatDuration(summary.yesterdayMin)}
      </p>
      <p>
        This week <strong>{formatDuration(summary.thisWeekMin)}</strong> · Last week {formatDuration(summary.lastWeekMin)}
      </p>
      <p className="muted small">7-day average {formatDuration(summary.average7Min)} a day</p>
      <Sparkline minutes={last14} color={label.color} />
    </Link>
  );
}

const PERIODS = [
  { days: 14, label: 'Last 14 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
] as const;

/**
 * FR-9.9: focus per day with a 7-day average trend line. With `labelId`, one label; otherwise
 * every tracked label. `title` is the section heading.
 */
export function DailyFocus({
  today,
  labelsById,
  labelId,
  title,
  color,
}: {
  today: ISODate;
  labelsById: Map<string, Label>;
  labelId?: string;
  title: string;
  color: string;
}) {
  const [days, setDays] = useState<number>(14);
  const from = shiftDate(today, 1 - days);
  // 6 extra days, so the average line starts on the first day shown.
  const fetchFrom = shiftDate(from, -6);
  const sessions = useLiveQuery(
    async (): Promise<FocusSession[]> =>
      labelId ? repos.focus.listForLabel(labelId, fetchFrom, today) : repos.focus.listBetween(fetchFrom, today),
    [labelId, fetchFrom, today],
  );

  const header = (
    <header className="screen-header">
      <h2>{title}</h2>
      <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>
        {PERIODS.map((p) => (
          <option key={p.days} value={p.days}>
            {p.label}
          </option>
        ))}
      </select>
    </header>
  );
  if (!sessions) return header;

  const counted = labelId ? sessions : sessions.filter((s) => isTracked(labelsById.get(s.labelId)));
  const all = dailyFocus(counted, fetchFrom, today);
  const average = trailingAverage(all, 7).slice(6);
  const shown = all.slice(6);
  const rows: DailyRow[] = shown.map((d, i) => ({
    day: format(parseISO(d.date), 'd MMM'),
    focusH: round2(d.focusMin / 60),
    averageH: average[i] === null ? null : round2(average[i]! / 60),
  }));
  const total = shown.reduce((sum, d) => sum + d.focusMin, 0);

  return (
    <>
      {header}
      {total === 0 ? (
        <p className="placeholder">No focus time in this period.</p>
      ) : (
        <>
          <p className="muted small">
            {formatDuration(total)} in {days} days, {formatDuration(total / days)} a day on average.
          </p>
          <LazyBoundary>
            <DailyChart rows={rows} color={color} description={PERIODS.find((p) => p.days === days)!.label.toLowerCase()} />
          </LazyBoundary>
        </>
      )}
    </>
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;
