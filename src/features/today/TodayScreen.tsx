import { addDays, format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { toISODate } from '../../domain/time';
import type { Gap } from '../../domain/timeline';
import { isTimed, type DayTask, type ISODate } from '../../domain/types';
import { getTimerAlerts } from '../../platform';
import { useLabels } from '../../ui/common';
import type { TaskFormValue } from '../../ui/TaskForm';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, SettingsIcon } from '../../ui/icons';
import { TimeLog } from '../../ui/TimeLog';
import { useTimedTaskId } from '../../ui/useTimedTaskId';
import { useToday } from '../../ui/useToday';
import { DayCalendar } from './DayCalendar';
import { DayPage, type PageRole } from './DayPage';
import { DayTaskEditor } from './DayTaskEditor';
import { DoneSheet } from './DoneSheet';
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
  const [doneFor, setDoneFor] = useState<DayTask | null>(null);
  // {} adds a task; { task } edits one; { prefill } fills in unknown time (FR-13.2).
  const [editing, setEditing] = useState<{ task?: DayTask; prefill?: TaskFormValue } | null>(null);
  // A jump to a day further away (the date picker, Today) fades that day in from its side.
  const [jump, setJump] = useState<{ date: ISODate; from: 'next' | 'prev' } | null>(null);
  const [picking, setPicking] = useState(false);

  // ?edit=<task id> opens that task's editor, e.g. from the timer's "make it end later".
  const editId = params.get('edit');
  const editTask = useLiveQuery(async () => (editId ? await repos.days.getTask(editId) : undefined), [editId]);
  const shown = editing ?? (editTask ? { task: editTask } : null);
  const closeEditor = () => {
    setEditing(null);
    if (editId) setParams(isToday ? {} : { date }, { replace: true });
  };

  const timedTaskId = useTimedTaskId();
  // The start button on the task scheduled now: straight into focus on the Timer screen.
  const startNow = (task: DayTask) => {
    // Browsers play sound, and some ask for notifications, only from a tap: do both in this one (FR-6.3, FR-6.4).
    getTimerAlerts().unlockSound();
    void getTimerAlerts().requestPermission();
    navigate(`/timer?task=${task.id}`, { state: { start: true } });
  };

  // FR-5.3: today's tasks open the timer. FR-7.3: past days open the time log to fix missed time.
  // FR-2.8: with Track time off, either opens how much was done.
  const openTask = (task: DayTask) => {
    if (!isTimed(task)) setDoneFor(task);
    else if (task.date === today) navigate(`/timer?task=${task.id}`);
    else setLogFor(task);
  };

  // FR-13.2: unknown time is filled in with its times, and counts as done (FR-13.4).
  const fillGap = (gap: Gap) =>
    setEditing({ prefill: { labelId: '', startMin: gap.startMin, endMin: gap.endMin } });

  const show = (next: ISODate) => setParams(next === today ? {} : { date: next });
  const pager = useDayPager({
    date,
    disabled: !!(shown || logFor || doneFor || picking),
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

  // The heading opens the calendar; the arrows (or a swipe) go a day at a time.
  const heading = isToday ? 'Today' : format(parseISO(date), 'EEE d MMM');

  const pages: [PageRole, ISODate][] = [
    ['prev', dayAfter(date, -1)],
    ['cur', date],
    ['next', dayAfter(date, 1)],
  ];

  return (
    <section>
      <header className="screen-header day-header">
        <h1 className={isToday ? undefined : 'date-title'}>
          <button className="date-heading" onClick={() => setPicking(true)} aria-label={`${heading}, choose a day`}>
            <span>{heading}</span>
            <ChevronDownIcon />
          </button>
        </h1>
        {picking && (
          <DayCalendar
            value={date}
            today={today}
            timedTaskId={timedTaskId}
            onPick={(next) => {
              setPicking(false);
              goTo(next);
            }}
            onClose={() => setPicking(false)}
          />
        )}
        <div className="header-actions">
          {!isToday && (
            <button className="chip" onClick={() => goTo(today)}>
              Today
            </button>
          )}
          <button className="icon-button ghost" onClick={() => pager.slide(-1)} aria-label="Previous day" title="Previous day">
            <ChevronLeftIcon />
          </button>
          <button className="icon-button ghost" onClick={() => pager.slide(1)} aria-label="Next day" title="Next day">
            <ChevronRightIcon />
          </button>
          <Link className="button icon-button ghost" to="/settings" aria-label="Settings" title="Settings">
            <SettingsIcon />
          </Link>
        </div>
      </header>

      <div className="day-pager" ref={pager.pagerRef} style={{ '--page-gap': `${PAGE_GAP_PX}px` } as CSSProperties}>
        <div className="day-track" ref={pager.trackRef}>
          {/* Keyed by date, so the day that slides in keeps what it has loaded. */}
          {labels &&
            pages.map(([role, day]) => (
              <DayPage
                key={day}
                date={day}
                role={role}
                today={today}
                labels={labels}
                enter={role === 'cur' && jump?.date === day ? jump.from : undefined}
                timedTaskId={timedTaskId}
                onTaskClick={day <= today ? openTask : undefined}
                // FR-4.1: hold any task to edit it.
                onTaskLongPress={(task) => setEditing({ task })}
                onStart={day === today ? startNow : undefined}
                // FR-2.8: the tick: all of it was done.
                onSetDone={day <= today ? (t, pct) => void repos.days.setDonePct(t.id, pct) : undefined}
                onAddTask={() => setEditing({})}
                onGapClick={fillGap}
                onOpenUnknown={() => navigate(`/unknown?date=${day}`)}
              />
            ))}
        </div>
      </div>

      {logFor && (
        <TimeLog task={logFor} label={labels?.byId.get(logFor.labelId)} today={today} onClose={() => setLogFor(null)} />
      )}

      {doneFor && <DoneSheet task={doneFor} label={labels?.byId.get(doneFor.labelId)} onClose={() => setDoneFor(null)} />}

      {shown && (
        <DayTaskEditor
          date={shown.task?.date ?? date}
          task={shown.task}
          prefill={shown.prefill}
          onClose={closeEditor}
        />
      )}
    </section>
  );
}
