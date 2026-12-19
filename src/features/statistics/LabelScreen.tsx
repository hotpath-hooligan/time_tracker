import { useLiveQuery } from 'dexie-react-hooks';
import { useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { goalLabelIds } from '../../domain/goals';
import { BackLink } from '../../ui/BackLink';
import { useLabels } from '../../ui/common';
import { goalTiming } from '../../ui/useGoalStats';
import { useLabelRecords } from '../../ui/useLabelRecords';
import { useToday } from '../../ui/useToday';
import { FocusSection, PartBars } from './FocusSection';
import { GoalCard } from './GoalCard';
import { Headline } from './Headline';
import { MilestoneCard } from './MilestoneCard';
import { PeriodBar } from './PeriodBar';
import { TimeMap } from './TimeMap';
import { usePeriod } from './usePeriod';
import { usePeriodStats } from './usePeriodStats';

const NO_TIME = { totalMin: 0, averageMin: null, changeMin: null };

/** FR-9.10: one label's goal or milestone, when its time was, and its focus. */
export function LabelScreen() {
  const { labelId = '' } = useParams();
  const today = useToday();
  const choice = usePeriod(today);
  const labels = useLabels();
  const goals = useLiveQuery(() => repos.goals.list(), []);
  const stats = usePeriodStats(choice.period, today, labelId);
  const records = useLabelRecords(today, labelId);

  if (!labels || !goals || !records || stats === undefined) return null;
  const label = labels.byId.get(labelId);
  const back = <BackLink to={`/statistics${choice.search}`}>Stats</BackLink>;
  if (!label) {
    return (
      <section>
        {back}
        <p className="error">Label not found.</p>
      </section>
    );
  }

  const goal = goals.find((g) => goalLabelIds(g).includes(label.id) && goalTiming(g, today) === 'active');
  const time = stats?.labels.at(0);
  const record = records.get(label.id);

  return (
    <section>
      {back}
      <h1>
        <span className="dot" style={{ background: label.color }} aria-hidden />
        {label.name}
      </h1>
      {goal ? (
        <GoalCard goal={goal} label={label} today={today} link />
      ) : (
        record && record.totalMin >= 1 && <MilestoneCard label={label} record={record} />
      )}

      <PeriodBar choice={choice} today={today} since={stats?.since} heading="h2" />
      {stats && (
        <>
          <div className="panel stats-panel">
            <Headline figures={time ?? NO_TIME} unit={stats.period.unit} />
            {/* A year's months have no time of day, and their bars come next. */}
            {time && stats.period.unit !== 'year' && (
              <TimeMap period={stats.period} columns={stats.columns} labels={labels} today={today} />
            )}
          </div>
          {stats.focus ? (
            <FocusSection period={stats.period} focus={stats.focus} records={records} color={label.color} today={today} />
          ) : (
            time && (
              <>
                <h2>{stats.period.unit === 'year' ? 'By month' : 'By day'}</h2>
                <div className="panel stats-panel">
                  <PartBars period={stats.period} parts={time.parts} color={label.color} today={today} />
                </div>
              </>
            )
          )}
        </>
      )}
    </section>
  );
}
