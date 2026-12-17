import { addDays, eachDayOfInterval, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { formatDuration, toISODate } from '../../domain/time';
import type { ISODate } from '../../domain/types';
import { BackLink } from '../../ui/BackLink';
import { errorMessage } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { useToday } from '../../ui/useToday';

const MAX_DAYS = 366;

interface Pending {
  dates: ISODate[];
  existing: ISODate[];
  focusMin: number;
}

export function ApplyScreen() {
  const navigate = useNavigate();
  const today = useToday();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => toISODate(addDays(parseISO(today), 6)));
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const taskCount = useLiveQuery(async () => (await repos.routine.listTasks()).length, []);

  async function check(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (to < from) return setError('End date must be on or after start date');
    const dates = eachDayOfInterval({ start: parseISO(from), end: parseISO(to) }).map(toISODate);
    if (dates.length > MAX_DAYS) return setError(`Choose ${MAX_DAYS} days or fewer`);

    const existing = await repos.days.existingPlanDates(dates);
    const focusMin = existing.length ? await repos.days.focusMinOnDates(existing) : 0;
    if (existing.length) setPending({ dates, existing, focusMin });
    else await apply(dates);
  }

  async function apply(dates: ISODate[]) {
    setBusy(true);
    try {
      await repos.days.applyRoutine(dates);
      navigate(dates.includes(today) ? '/today' : `/today?date=${dates[0]}`);
    } catch (err) {
      setError(errorMessage(err));
      setPending(null);
    } finally {
      setBusy(false);
    }
  }

  if (taskCount === undefined) return null;
  if (taskCount === 0) {
    return (
      <section>
        <BackLink to="/routine">Routine</BackLink>
        <h1>Apply routine</h1>
        <p className="placeholder">
          Your routine has no tasks. <Link to="/routine">Add tasks to the routine</Link> first.
        </p>
      </section>
    );
  }

  return (
    <section>
      <BackLink to="/routine">Routine</BackLink>
      <h1>Apply routine</h1>
      <p className="muted">Copies your routine's {taskCount} tasks onto each day in the range.</p>
      <form className="form" onSubmit={check}>
        <div className="row">
          <label>
            From
            <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" required value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          Apply
        </button>
      </form>

      {pending && (
        <Modal title="Replace existing days?" onClose={() => setPending(null)}>
          <p>
            {pending.existing.length === 1 ? '1 day already has' : `${pending.existing.length} days already have`} a
            plan. Applying replaces {pending.existing.length === 1 ? 'its' : 'their'} tasks, including any edits made
            to those days.
          </p>
          {pending.focusMin > 0 && (
            <p className="error">This deletes {formatDuration(pending.focusMin)} of recorded focus time.</p>
          )}
          <div className="actions">
            <span className="spacer" />
            <button disabled={busy} onClick={() => setPending(null)}>
              Cancel
            </button>
            <button className="danger" disabled={busy} onClick={() => apply(pending.dates)}>
              Replace
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
