import { addDays, format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { toISODate } from '../../domain/time';
import type { DayTask } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { SettingsIcon } from '../../ui/icons';
import { TimeLog } from '../../ui/TimeLog';
import { useToday } from '../../ui/useToday';
import { DayTaskEditor } from './DayTaskEditor';
import { DayView } from './DayView';

/** A horizontal swipe at least this long, and mostly sideways, changes the day. */
const SWIPE_MIN_PX = 60;

export function TodayScreen() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const date = params.get('date') ?? today;
  const isToday = date === today;
  const labels = useLabels();
  const [logFor, setLogFor] = useState<DayTask | null>(null);
  // {} adds a task; { task } edits one.
  const [editing, setEditing] = useState<{ task?: DayTask } | null>(null);
  const [slide, setSlide] = useState<'next' | 'prev' | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  // ?edit=<task id> opens that task's editor, e.g. from the timer's "make it end later".
  const editId = params.get('edit');
  const editTask = useLiveQuery(async () => (editId ? await repos.days.getTask(editId) : undefined), [editId]);
  const shown = editing ?? (editTask ? { task: editTask } : null);
  const closeEditor = () => {
    setEditing(null);
    if (editId) setParams(isToday ? {} : { date }, { replace: true });
  };

  const taskCount = useLiveQuery(async () => (await repos.days.listTasks(date)).length, [date]);
  const routineCount = useLiveQuery(async () => (await repos.routine.listTasks()).length, []);

  const goTo = (next: string) => {
    setSlide(next > date ? 'next' : next < date ? 'prev' : null);
    setParams(next === today ? {} : { date: next });
  };
  const shift = (days: number) => goTo(toISODate(addDays(parseISO(date), days)));

  // Swipe left for the next day, right for the previous one, anywhere on the screen (the
  // content can be much shorter than it). Not while a dialog is open, or from a form field
  // or the bottom bar.
  const onTouchStart = useEffectEvent((e: TouchEvent) => {
    const target = e.target as Element;
    const ignore = shown || logFor || e.touches.length > 1 || target.closest('dialog, input, select, textarea, .tab-bar');
    touchStart.current = ignore ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
  });
  const onTouchEnd = useEffectEvent((e: TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > 2 * Math.abs(dy)) shift(dx < 0 ? 1 : -1);
  });
  useEffect(() => {
    const start = (e: TouchEvent) => onTouchStart(e);
    const end = (e: TouchEvent) => onTouchEnd(e);
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchend', end, { passive: true });
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchend', end);
    };
  }, []);

  return (
    <section>
      <header className="screen-header">
        <h1>{isToday ? 'Today' : format(parseISO(date), 'EEE d MMM')}</h1>
        <div className="header-actions">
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
          onChange={(e) => e.target.value && goTo(e.target.value)}
        />
        <button onClick={() => shift(1)} aria-label="Next day">
          ›
        </button>
        {!isToday && (
          <button className="date-nav-today" onClick={() => goTo(today)}>
            Today
          </button>
        )}
      </nav>

      {/* Keyed by date so each new day slides in from the side it came from. */}
      <div key={date} className={slide ? `day-slide-${slide}` : undefined}>
        <DayView
          date={date}
          isToday={isToday}
          // FR-5.3: today's tasks open the timer. FR-7.3: past days open the time log to fix missed time.
          onTaskClick={isToday ? (t) => navigate(`/timer?task=${t.id}`) : date < today ? setLogFor : undefined}
          // FR-4.3: hold any task to edit it.
          onTaskLongPress={(task) => setEditing({ task })}
        />
      </div>

      {logFor && (
        <TimeLog task={logFor} label={labels?.byId.get(logFor.labelId)} today={today} onClose={() => setLogFor(null)} />
      )}

      {/* FR-4.1: a day can be planned by hand; the routine is optional. */}
      {taskCount === 0 ? (
        <div className="empty">
          <p className="placeholder">Nothing planned for this day.</p>
          <div className="actions">
            <button className="primary" onClick={() => setEditing({})}>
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
          <>
            <p className="muted small center">
              {isToday ? 'Tap a task to time it. ' : date < today ? 'Tap a task to fix its time. ' : ''}Hold a task to
              edit it. Swipe to change day.
            </p>
            <div className="actions">
              <button onClick={() => setEditing({})}>Add task</button>
            </div>
          </>
        )
      )}

      {shown && <DayTaskEditor date={shown.task?.date ?? date} task={shown.task} onClose={closeEditor} />}
    </section>
  );
}
