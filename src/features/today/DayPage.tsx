import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import type { DayTask, ISODate } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { PlusIcon } from '../../ui/icons';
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
  /** The task the timer is running on, if any. */
  timedTaskId?: string;
  /** Show "Hold a task to edit it" under the tasks, until the user has done it once. */
  editHint: boolean;
  onTaskClick?: (task: DayTask) => void;
  onTaskLongPress: (task: DayTask) => void;
  onStart?: (task: DayTask) => void;
  onAddTask: () => void;
}

/** One day on Today: its tasks, or a prompt to plan it. Nothing shows until it has loaded. */
export function DayPage({
  date,
  role,
  isToday,
  labels,
  routineCount,
  enter,
  timedTaskId,
  editHint,
  onTaskClick,
  onTaskLongPress,
  onStart,
  onAddTask,
}: Props) {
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
        timedTaskId={timedTaskId}
        onTaskClick={onTaskClick}
        onTaskLongPress={onTaskLongPress}
        onStart={onStart}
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
          <button type="button" className="add-row" onClick={onAddTask}>
            <PlusIcon />
            Add task
          </button>
          {editHint && <p className="muted small center">Hold a task to edit it.</p>}
        </>
      )}
    </div>
  );
}
