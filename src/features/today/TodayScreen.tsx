import { addDays, format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { toISODate } from '../../domain/time';
import type { DayTask } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { SettingsIcon } from '../../ui/icons';
import { TaskForm } from '../../ui/TaskForm';
import { TimeLog } from '../../ui/TimeLog';
import { useToday } from '../../ui/useToday';
import { DayView } from './DayView';

export function TodayScreen() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const date = params.get('date') ?? today;
  const isToday = date === today;
  const labels = useLabels();
  const [logFor, setLogFor] = useState<DayTask | null>(null);
  const [adding, setAdding] = useState(false);

  const taskCount = useLiveQuery(async () => (await repos.days.listTasks(date)).length, [date]);
  const routineCount = useLiveQuery(async () => (await repos.routine.listTasks()).length, []);

  const shift = (days: number) => {
    const next = toISODate(addDays(parseISO(date), days));
    setParams(next === today ? {} : { date: next });
  };

  return (
    <section>
      <header className="screen-header">
        <h1>{isToday ? 'Today' : format(parseISO(date), 'EEE d MMM')}</h1>
        <div className="header-actions">
          <Link className="button" to={`/day/${date}`}>
            Edit day
          </Link>
          <Link className="button icon-button" to="/settings" aria-label="Settings" title="Settings">
            <SettingsIcon />
          </Link>
        </div>
      </header>

      <nav className="date-nav" aria-label="Change date">
        <button onClick={() => shift(-1)} aria-label="Previous day">
          ‹
        </button>
        <input
          type="date"
          value={date}
          onChange={(e) => e.target.value && setParams(e.target.value === today ? {} : { date: e.target.value })}
        />
        <button onClick={() => shift(1)} aria-label="Next day">
          ›
        </button>
        {!isToday && <button onClick={() => setParams({})}>Today</button>}
      </nav>

      <DayView
        date={date}
        isToday={isToday}
        // FR-5.3: today's tasks open the timer. FR-7.3: past days open the time log to fix missed time.
        onTaskClick={isToday ? (t) => navigate(`/timer?task=${t.id}`) : date < today ? setLogFor : undefined}
      />

      {logFor && (
        <TimeLog task={logFor} label={labels?.byId.get(logFor.labelId)} today={today} onClose={() => setLogFor(null)} />
      )}

      {/* FR-4.1: a day can be planned by hand; the routine is optional. */}
      {taskCount === 0 ? (
        <div className="empty">
          <p className="placeholder">Nothing planned for this day.</p>
          <div className="actions">
            <button className="primary" onClick={() => setAdding(true)}>
              Add task
            </button>
            {routineCount ? (
              <Link className="button" to="/apply">
                Apply routine
              </Link>
            ) : (
              <Link className="button" to="/routine">
                Create a routine
              </Link>
            )}
          </div>
        </div>
      ) : (
        taskCount !== undefined && (
          <div className="actions">
            <button onClick={() => setAdding(true)}>Add task</button>
          </div>
        )
      )}

      {adding && (
        <TaskForm
          title="Add task"
          allowOvernight
          onSave={(v) => repos.days.saveTask({ ...v, date })}
          onClose={() => setAdding(false)}
        />
      )}
    </section>
  );
}
