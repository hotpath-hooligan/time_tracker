import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '../../db/repositories';
import { formatDuration } from '../../domain/time';
import { isTaskTracked, type DayTask, type ISODate } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { TaskRow } from '../../ui/TaskRow';
import { useNowMin } from '../../ui/useNowMin';

interface Props {
  date: ISODate;
  isToday: boolean;
  onTaskClick?: (task: DayTask) => void;
  /** Any task, tracked or not. */
  onTaskLongPress?: (task: DayTask) => void;
}

export function DayView({ date, isToday, onTaskClick, onTaskLongPress }: Props) {
  const tasks = useLiveQuery(() => repos.days.listTasks(date), [date]);
  const totals = useLiveQuery(() => repos.focus.totalsForDate(date), [date]);
  const labels = useLabels();
  const nowMin = useNowMin(isToday);

  if (!tasks || !totals || !labels) return null;
  if (tasks.length === 0) return null;

  // FR-2.6, FR-2.7: untracked tasks (lunch, commute) are shown but left out of the totals.
  const tracked = tasks.filter((t) => isTaskTracked(t, labels.byId.get(t.labelId)));
  const scheduledMin = tracked.reduce((s, t) => s + t.endMin - t.startMin, 0);
  const focusMin = tracked.reduce((s, t) => s + (totals[t.id] ?? 0), 0) / 60;

  return (
    <>
      {scheduledMin > 0 && (
        <p className="muted">
          {`${formatDuration(focusMin)} focused of ${formatDuration(scheduledMin)} scheduled`}
          {` (${Math.round((focusMin / scheduledMin) * 100)}%)`}
        </p>
      )}
      <ul className="task-list">
        {tasks.map((t) => {
          const label = labels.byId.get(t.labelId);
          const highlight = isToday && nowMin >= t.startMin && nowMin < t.endMin;
          const onLongPress = onTaskLongPress ? () => onTaskLongPress(t) : undefined;
          if (!isTaskTracked(t, label)) {
            return (
              <TaskRow
                key={t.id}
                startMin={t.startMin}
                endMin={t.endMin}
                label={label}
                highlight={highlight}
                dimmed
                onLongPress={onLongPress}
              >
                <span className="progress-text">Not tracked</span>
              </TaskRow>
            );
          }
          const lengthMin = t.endMin - t.startMin;
          const doneMin = (totals[t.id] ?? 0) / 60;
          const pct = Math.round((doneMin / lengthMin) * 100);
          return (
            <TaskRow
              key={t.id}
              startMin={t.startMin}
              endMin={t.endMin}
              label={label}
              highlight={highlight}
              onClick={onTaskClick ? () => onTaskClick(t) : undefined}
              onLongPress={onLongPress}
            >
              <span className="progress-text">
                {formatDuration(doneMin)} of {formatDuration(lengthMin)} ({pct}%)
              </span>
              <span
                className="progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(pct, 100)}
              >
                <span style={{ width: `${Math.min(pct, 100)}%` }} />
              </span>
            </TaskRow>
          );
        })}
      </ul>
    </>
  );
}
