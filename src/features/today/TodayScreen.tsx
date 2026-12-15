import { addDays, format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { toISODate } from '../../domain/time';
import type { DayTask, ISODate } from '../../domain/types';
import { isNative } from '../../platform';
import { useLabels } from '../../ui/common';
import { ChevronDownIcon, SettingsIcon } from '../../ui/icons';
import { TimeLog } from '../../ui/TimeLog';
import { useToday } from '../../ui/useToday';
import { DayPage, type PageRole } from './DayPage';
import { DayTaskEditor } from './DayTaskEditor';
import { PAGE_GAP_PX, useDayPager } from './useDayPager';

const dayAfter = (date: ISODate, days: number) => toISODate(addDays(parseISO(date), days));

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
  // A jump to a day further away (the date picker, Today) fades that day in from its side.
  const [jump, setJump] = useState<{ date: ISODate; from: 'next' | 'prev' } | null>(null);

  // ?edit=<task id> opens that task's editor, e.g. from the timer's "make it end later".
  const editId = params.get('edit');
  const editTask = useLiveQuery(async () => (editId ? await repos.days.getTask(editId) : undefined), [editId]);
  const shown = editing ?? (editTask ? { task: editTask } : null);
  const closeEditor = () => {
    setEditing(null);
    if (editId) setParams(isToday ? {} : { date }, { replace: true });
  };

  const routineCount = useLiveQuery(async () => (await repos.routine.listTasks()).length, []);

  const show = (next: ISODate) => setParams(next === today ? {} : { date: next });
  const pager = useDayPager({
    date,
    disabled: !!(shown || logFor),
    onSlid: (dir) => {
      setJump(null);
      show(dayAfter(date, dir));
    },
  });
  // The day before or after slides; any other day fades in once it has loaded.
  const goTo = (next: ISODate) => {
    if (next === date) return;
    const dir = next > date ? 1 : -1;
    if (next === dayAfter(date, dir)) return pager.slide(dir);
    setJump({ date: next, from: dir > 0 ? 'next' : 'prev' });
    show(next);
  };

  // The Android app swipes between days, so it has no date bar: the heading opens the date picker.
  const pickerRef = useRef<HTMLInputElement>(null);
  const openPicker = () => {
    const input = pickerRef.current;
    if (!input) return;
    // Older WebViews have no showPicker(); a click opens the picker there.
    if (typeof input.showPicker === 'function') input.showPicker();
    else input.click();
  };
  const heading = isToday ? 'Today' : format(parseISO(date), 'EEE d MMM');
  const pickDate = (value: string) => value && goTo(value);

  const pages: [PageRole, ISODate][] = [
    ['prev', dayAfter(date, -1)],
    ['cur', date],
    ['next', dayAfter(date, 1)],
  ];

  return (
    <section>
      <header className="screen-header">
        {isNative ? (
          <>
            <h1>
              <button className="date-heading" onClick={openPicker} aria-label={`${heading}, choose a day`}>
                {heading}
                <ChevronDownIcon />
              </button>
            </h1>
            <input
              ref={pickerRef}
              className="sr-only"
              type="date"
              tabIndex={-1}
              aria-hidden
              value={date}
              onChange={(e) => pickDate(e.target.value)}
            />
          </>
        ) : (
          <h1>{heading}</h1>
        )}
        <div className="header-actions">
          {isNative && !isToday && <button onClick={() => goTo(today)}>Today</button>}
          <Link className="button icon-button" to="/settings" aria-label="Settings" title="Settings">
            <SettingsIcon />
          </Link>
        </div>
      </header>

      {!isNative && (
        <nav className="date-nav" aria-label="Change date">
          <button onClick={() => pager.slide(-1)} aria-label="Previous day">
            ‹
          </button>
          <input type="date" value={date} onChange={(e) => pickDate(e.target.value)} />
          <button onClick={() => pager.slide(1)} aria-label="Next day">
            ›
          </button>
          {!isToday && (
            <button className="date-nav-today" onClick={() => goTo(today)}>
              Today
            </button>
          )}
        </nav>
      )}

      <div className="day-pager" ref={pager.pagerRef} style={{ '--page-gap': `${PAGE_GAP_PX}px` } as CSSProperties}>
        <div className="day-track" ref={pager.trackRef}>
          {/* Keyed by date, so the day that slides in keeps what it has loaded. */}
          {labels &&
            pages.map(([role, day]) => (
              <DayPage
                key={day}
                date={day}
                role={role}
                isToday={day === today}
                labels={labels}
                routineCount={routineCount}
                enter={role === 'cur' && jump?.date === day ? jump.from : undefined}
                // FR-5.3: today's tasks open the timer. FR-7.3: past days open the time log to fix missed time.
                onTaskClick={day === today ? (t) => navigate(`/timer?task=${t.id}`) : day < today ? setLogFor : undefined}
                // FR-4.3: hold any task to edit it.
                onTaskLongPress={(task) => setEditing({ task })}
                onAddTask={() => setEditing({})}
              />
            ))}
        </div>
      </div>

      {logFor && (
        <TimeLog task={logFor} label={labels?.byId.get(logFor.labelId)} today={today} onClose={() => setLogFor(null)} />
      )}

      {shown && <DayTaskEditor date={shown.task?.date ?? date} task={shown.task} onClose={closeEditor} />}
    </section>
  );
}
