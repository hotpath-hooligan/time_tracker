import { formatDuration } from '../../domain/time';
import { isTracked, type DayTask } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { PlayIcon } from '../../ui/icons';
import { Progress } from '../../ui/Progress';
import { TaskRow, Timeline } from '../../ui/TaskRow';
import { useNowMin } from '../../ui/useNowMin';

interface Props {
  tasks: DayTask[];
  /** Focus seconds by day task id. */
  totals: Record<string, number>;
  labels: Labels;
  isToday: boolean;
  /** The task the timer is running on: it needs no start button. */
  timedTaskId?: string;
  onTaskClick?: (task: DayTask) => void;
  /** Any task, tracked or not. */
  onTaskLongPress?: (task: DayTask) => void;
  /** Starts focus at once on the task scheduled now (today only). */
  onStart?: (task: DayTask) => void;
}

export function DayView({ tasks, totals, labels, isToday, timedTaskId, onTaskClick, onTaskLongPress, onStart }: Props) {
  const nowMin = useNowMin(isToday);

  if (tasks.length === 0) return null;

  // FR-2.6: untracked tasks (lunch, commute) are shown but left out of the totals.
  const tracked = tasks.filter((t) => isTracked(t));
  const scheduledMin = tracked.reduce((s, t) => s + t.endMin - t.startMin, 0);
  const focusMin = tracked.reduce((s, t) => s + (totals[t.id] ?? 0), 0) / 60;
  const dayPct = scheduledMin > 0 ? Math.round((focusMin / scheduledMin) * 100) : 0;

  return (
    <>
      {/* FR-9.1: the day's focus against what's scheduled. */}
      {scheduledMin > 0 && (
        <div className="day-summary">
          <p>
            <strong>{formatDuration(focusMin)}</strong> of {formatDuration(scheduledMin)}
            <span className="day-summary-pct">{dayPct}%</span>
          </p>
          <Progress pct={dayPct} color="var(--accent)" />
        </div>
      )}
      <Timeline
        blocks={tasks}
        nowMin={isToday ? nowMin : undefined}
        renderBlock={(t) => {
          const label = labels.byId.get(t.labelId);
          const now = isToday && nowMin >= t.startMin && nowMin < t.endMin;
          const lengthMin = t.endMin - t.startMin;
          const onLongPress = onTaskLongPress ? () => onTaskLongPress(t) : undefined;
          if (!isTracked(t)) {
            return (
              <TaskRow
                key={t.id}
                startMin={t.startMin}
                endMin={t.endMin}
                label={label}
                highlight={now}
                dimmed
                meta={formatDuration(lengthMin)}
                onLongPress={onLongPress}
              />
            );
          }
          const doneMin = (totals[t.id] ?? 0) / 60;
          const pct = Math.round((doneMin / lengthMin) * 100);
          return (
            <TaskRow
              key={t.id}
              startMin={t.startMin}
              endMin={t.endMin}
              label={label}
              highlight={now}
              // FR-7.2: past 100% the text says how far.
              meta={
                doneMin > 0
                  ? `${formatDuration(doneMin)} of ${formatDuration(lengthMin)}${pct > 100 ? ` (${pct}%)` : ''}`
                  : formatDuration(lengthMin)
              }
              onClick={onTaskClick ? () => onTaskClick(t) : undefined}
              onLongPress={onLongPress}
              action={
                now && onStart && timedTaskId !== t.id ? (
                  <button type="button" className="block-play" aria-label={`Start focus on ${label?.name ?? 'this task'}`} onClick={() => onStart(t)}>
                    <PlayIcon />
                  </button>
                ) : undefined
              }
            >
              {doneMin > 0 && <Progress pct={pct} />}
            </TaskRow>
          );
        }}
      />
    </>
  );
}
