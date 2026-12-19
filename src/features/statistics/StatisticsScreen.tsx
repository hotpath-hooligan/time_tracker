import { useLabels } from '../../ui/common';
import { useToday } from '../../ui/useToday';
import { FocusSection } from './FocusSection';
import { PeriodBar } from './PeriodBar';
import { TimeMap } from './TimeMap';
import { TimeTable } from './TimeTable';
import { usePeriod } from './usePeriod';
import { usePeriodStats } from './usePeriodStats';

/** FR-9.2: where a week, month or year went: all of its time, then its focus. */
export function StatisticsScreen() {
  const today = useToday();
  const choice = usePeriod(today);
  const labels = useLabels();
  const stats = usePeriodStats(choice.period, today);

  return (
    <section>
      <PeriodBar choice={choice} today={today} since={stats?.since} heading="h1" />
      {stats === null && <p className="placeholder">Nothing yet.</p>}
      {stats && labels && (
        <>
          <div className="panel stats-panel">
            <TimeMap period={stats.period} columns={stats.columns} labels={labels} today={today} />
            <TimeTable key={stats.period.from + stats.period.unit} stats={stats} labels={labels} search={choice.search} />
          </div>
          {stats.focus && (
            <FocusSection period={stats.period} focus={stats.focus} color="var(--accent)" today={today} labels={labels} />
          )}
        </>
      )}
    </section>
  );
}
