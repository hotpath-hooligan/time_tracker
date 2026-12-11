import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { focusSummary, summaryStart } from '../../domain/focusHistory';
import { isTracked } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { goalTiming } from '../../ui/useGoalStats';
import { useToday } from '../../ui/useToday';
import { DailyFocus, FocusFigures } from './FocusHistory';
import { GoalCard } from './GoalCard';

/** FR-9.10: one label's goal (if any), today / week figures, and daily history. */
export function LabelScreen() {
  const { labelId = '' } = useParams();
  const today = useToday();
  const labels = useLabels();
  const goals = useLiveQuery(() => repos.goals.list(), []);
  const start = summaryStart(today);
  const sessions = useLiveQuery(() => repos.focus.listForLabel(labelId, start, today), [labelId, start, today]);

  if (!labels || !goals || !sessions) return null;
  const label = labels.byId.get(labelId);
  const back = (
    <p>
      <Link to="/statistics">‹ Statistics</Link>
    </p>
  );
  if (!label) {
    return (
      <section>
        {back}
        <p className="error">Label not found.</p>
      </section>
    );
  }

  const goal = goals.find((g) => g.labelId === label.id && goalTiming(g, today) === 'active');

  return (
    <section>
      {back}
      <h1>
        <span className="dot" style={{ background: label.color }} aria-hidden />
        {label.name}
      </h1>

      {!isTracked(label) ? (
        <p className="placeholder">
          Time isn't tracked for this label. Turn it on in <Link to="/settings">Settings</Link>.
        </p>
      ) : (
        <>
          {goal ? (
            <div className="cards">
              <GoalCard goal={goal} label={label} today={today} link={false} />
            </div>
          ) : (
            <p className="muted">
              No target. <Link to="/goals">Set a goal</Link> to track pace toward a total.
            </p>
          )}
          <FocusFigures summary={focusSummary(sessions, today)} />
          <DailyFocus today={today} labelsById={labels.byId} labelId={label.id} title="History" color={label.color} />
        </>
      )}
    </section>
  );
}
