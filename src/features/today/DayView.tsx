import { formatDuration, MINUTES_PER_DAY } from '../../domain/time';
import { unknownTime, type Gap } from '../../domain/timeline';
import { splitRows, timeSpent } from '../../domain/timeSpent';
import { isTracked, type DayTask } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { ChevronRightIcon, PlayIcon } from '../../ui/icons';
import { Progress } from '../../ui/Progress';
import { SplitBar } from '../../ui/SplitBar';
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

  // FR-9.1: the day so far, every block counted, tracked or not, as on Stats → Day (FR-9.11).
  const split = splitRows(timeSpent([{ date: tasks[0].date, elapsedMin, tasks }]), (id) => labels.byId.get(id));
  // FR-13.1: time gone by that no task covers.
  const unknownMin = unknownTime(tasks, elapsedMin).reduce((sum, r) => sum + r.endMin - r.startMin, 0);

  return (
    <>
      {split.length > 0 && (
        <div className="day-split">
          <SplitBar
            rows={split}
            futureMin={isToday ? MINUTES_PER_DAY - elapsedMin : 0}
            label={split.map((r) => `${r.name} ${formatDuration(r.minutes)}`).join(', ')}
          />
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
