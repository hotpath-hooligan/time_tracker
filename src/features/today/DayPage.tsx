import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '../../db/repositories';
import { dayElapsedMin, type Gap } from '../../domain/timeline';
import type { DayTask, ISODate } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { PlusIcon } from '../../ui/icons';
import { useNowMin } from '../../ui/useNowMin';
import { DayView } from './DayView';

export type PageRole = 'prev' | 'cur' | 'next';

interface Props {
  date: ISODate;
  /** The day shown, or the one either side of it, kept ready to slide in (useDayPager). */
  role: PageRole;
  today: ISODate;
  labels: Labels;
  /** After a jump to a day further away, it fades in from this side once it has loaded. */
  enter?: 'next' | 'prev';
  /** The task the timer is running on, if any. */
  timedTaskId?: string;
  onTaskClick?: (task: DayTask) => void;
  onTaskLongPress: (task: DayTask) => void;
  onStart?: (task: DayTask) => void;
  onSetDone?: (task: DayTask, pct: number) => void;
  onAddTask: () => void;
  /** FR-13.2: fills in a gap that has passed. */
  onGapClick: (gap: Gap) => void;
  /** FR-13.3: opens the Unknown time screen. Not offered for a day still to come. */
  onOpenUnknown: () => void;
}

/** One day on Today: its tasks, or a prompt to plan it. Nothing shows until it has loaded. */
export function DayPage({
  date,
  role,
  today,
  labels,
  enter,
  timedTaskId,
  onTaskClick,
  onTaskLongPress,
  onStart,
  onSetDone,
  onAddTask,
  onGapClick,
  onOpenUnknown,
}: Props) {
  const isToday = date === today;
  const nowMin = useNowMin(isToday);
  const elapsedMin = dayElapsedMin(date, today, nowMin);
  const tasks = useLiveQuery(() => repos.days.listTasks(date), [date]);
  const totals = useLiveQuery(() => repos.focus.totalsForDate(date), [date]);
  if (!tasks || !totals) return null;

  const side = role !== 'cur';
  const className = ['day-page', side && `side ${role}`, enter && `day-slide-${enter}`].filter(Boolean).join(' ');

  return (
    // The days either side are only there to be seen while sliding: not focusable or read out.
    <div className={className} inert={side} aria-hidden={side || undefined}>
      <DayView
        date={date}
        tasks={tasks}
        totals={totals}
        labels={labels}
        isToday={isToday}
        elapsedMin={elapsedMin}
        timedTaskId={timedTaskId}
        onTaskClick={onTaskClick}
        onTaskLongPress={onTaskLongPress}
        onStart={onStart}
        onSetDone={onSetDone}
        onGapClick={onGapClick}
        onOpenUnknown={elapsedMin > 0 ? onOpenUnknown : undefined}
      />

      {/* FR-4.1: days are planned by hand. */}
      {tasks.length === 0 ? (
        <div className="empty">
          <p className="placeholder">Nothing planned for this day.</p>
          <div className="actions">
            <button className="primary" onClick={onAddTask}>
              Add
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="add-row" onClick={onAddTask}>
          <PlusIcon />
          Add
        </button>
      )}
    </div>
  );
}
