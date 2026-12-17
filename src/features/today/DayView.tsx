import { formatDuration } from '../../domain/time';
import { unknownTime, type Gap } from '../../domain/timeline';
import { isTracked, type DayTask } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { ChevronRightIcon, PlayIcon } from '../../ui/icons';
import { Progress } from '../../ui/Progress';
import { GapRow, TaskRow, Timeline } from '../../ui/TaskRow';

interface Props {
  tasks: DayTask[];
  /** Focus seconds by day task id. */
  totals: Record<string, number>;
  labels: Labels;
  isToday: boolean;
  /** How much of the day has gone (dayElapsedMin): all of a past day, today up to now. */
  elapsedMin: number;
  /** The task the timer is running on: it needs no start button. */
  timedTaskId?: string;
  onTaskClick?: (task: DayTask) => void;
  /** Any task, tracked or not. */
  onTaskLongPress?: (task: DayTask) => void;
  /** Starts focus at once on the task scheduled now (today only). */
  onStart?: (task: DayTask) => void;
  /** FR-13.2: fills in a gap that has passed. */
  onGapClick?: (gap: Gap) => void;
  /** FR-13.3: opens the Unknown time screen for the day. */
  onOpenUnknown?: () => void;
}

export function DayView({
  tasks,
  totals,
  labels,
  isToday,
  elapsedMin,
  timedTaskId,
  onTaskClick,
  onTaskLongPress,
  onStart,
  onGapClick,
  onOpenUnknown,
}: Props) {
  if (tasks.length === 0) return null;

  // FR-2.6: untracked tasks (lunch, commute) are shown but left out of the totals.
  const tracked = tasks.filter((t) => isTracked(t));
  const scheduledMin = tracked.reduce((s, t) => s + t.endMin - t.startMin, 0);
  const focusMin = tracked.reduce((s, t) => s + (totals[t.id] ?? 0), 0) / 60;
  const dayPct = scheduledMin > 0 ? Math.round((focusMin / scheduledMin) * 100) : 0;
  // FR-13.1: time gone by that no task covers.
  const unknownMin = unknownTime(tasks, elapsedMin).reduce((sum, r) => sum + r.endMin - r.startMin, 0);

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
      {onOpenUnknown && unknownMin > 0 && (
        <button type="button" className="day-unknown" onClick={onOpenUnknown}>
          {formatDuration(unknownMin)} unknown
          <ChevronRightIcon />
        </button>
      )}
      <Timeline
        blocks={tasks}
        nowMin={elapsedMin}
        renderGap={(gap) => <GapRow gap={gap} onClick={gap.past && onGapClick ? () => onGapClick(gap) : undefined} />}
        renderBlock={(t) => {
          const label = labels.byId.get(t.labelId);
          const now = isToday && elapsedMin >= t.startMin && elapsedMin < t.endMin;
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
