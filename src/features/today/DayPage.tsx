import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import type { DayTask, ISODate } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { DayView } from './DayView';

export type PageRole = 'prev' | 'cur' | 'next';

interface Props {
  date: ISODate;
  /** The day shown, or the one either side of it, kept ready to slide in (useDayPager). */
  role: PageRole;
  isToday: boolean;
  labels: Labels;
  routineCount: number | undefined;
  /** After a jump to a day further away, it fades in from this side once it has loaded. */
  enter?: 'next' | 'prev';
  onTaskClick?: (task: DayTask) => void;
  onTaskLongPress: (task: DayTask) => void;
  onAddTask: () => void;
}

/** One day on Today: its tasks, or a prompt to plan it. Nothing shows until it has loaded. */
export function DayPage({ date, role, isToday, labels, routineCount, enter, onTaskClick, onTaskLongPress, onAddTask }: Props) {
  const tasks = useLiveQuery(() => repos.days.listTasks(date), [date]);
  const totals = useLiveQuery(() => repos.focus.totalsForDate(date), [date]);
  if (!tasks || !totals) return null;

  const side = role !== 'cur';
  const className = ['day-page', side && `side ${role}`, enter && `day-slide-${enter}`].filter(Boolean).join(' ');

  return (
    // The days either side are only there to be seen while sliding: not focusable or read out.
    <div className={className} inert={side} aria-hidden={side || undefined}>
      <DayView
        tasks={tasks}
        totals={totals}
        labels={labels}
        isToday={isToday}
        onTaskClick={onTaskClick}
        onTaskLongPress={onTaskLongPress}
      />

      {/* FR-4.1: a day can be planned by hand; the routine is optional. */}
      {tasks.length === 0 ? (
        <div className="empty">
          <p className="placeholder">Nothing planned for this day.</p>
          <div className="actions">
            <button className="primary" onClick={onAddTask}>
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
        <>
          <p className="muted small center">
            {isToday ? 'Tap a task to time it. ' : onTaskClick ? 'Tap a task to fix its time. ' : ''}Hold a task to edit
            it. Swipe to change day.
          </p>
          <div className="actions">
            <button onClick={onAddTask}>Add task</button>
          </div>
        </>
      )}
    </div>
  );
}
