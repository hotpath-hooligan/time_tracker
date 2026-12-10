import { addDays, format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { toISODate } from '../../domain/time';
import { useToday } from '../../ui/useToday';
import { DayView } from './DayView';

export function TodayScreen() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const date = params.get('date') ?? today;
  const isToday = date === today;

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
        <Link className="button" to={`/day/${date}`}>
          Edit day
        </Link>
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
        // Timer screen is the next feature; tapping a task will open it (FR-5.3).
        onTaskClick={isToday ? () => navigate('/timer') : undefined}
      />

      {taskCount === 0 && (
        <div className="empty">
          <p className="placeholder">Nothing planned for this day.</p>
          {routineCount ? (
            <Link className="button primary" to="/apply">
              Apply routine
            </Link>
          ) : (
            <Link className="button primary" to="/routine">
              Create your routine
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
