import type { CSSProperties } from 'react';
import { formatDuration, MINUTES_PER_DAY } from '../../domain/time';
import type { Gap } from '../../domain/timeline';
import { isSystemLabel } from '../../domain/systemLabels';
import { taskName } from '../../domain/taskNames';
import { pctDone, splitRows, timeSpent, wasDone, type SplitRow } from '../../domain/timeSpent';
import { isTimed, type DayTask, type ISODate } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { CheckIcon, ChevronRightIcon, PlayIcon } from '../../ui/icons';
import { Progress } from '../../ui/Progress';
import { SplitBar } from '../../ui/SplitBar';
import { GapRow, TaskRow, Timeline } from '../../ui/TaskRow';

interface Props {
  date: ISODate;
  tasks: DayTask[];
  /** Focus seconds by day task id. */
  totals: Record<string, number>;
  labels: Labels;
  isToday: boolean;
  /** How much of the day has gone (dayElapsedMin): all of a past day, today up to now. */
  elapsedMin: number;
  /** The task the timer is running on: it counts as done, and needs no start button. */
  timedTaskId?: string;
  onTaskClick?: (task: DayTask) => void;
  /** Any task, whatever its label. */
  onTaskLongPress?: (task: DayTask) => void;
  /** Starts focus at once on the task scheduled now (today only). */
  onStart?: (task: DayTask) => void;
  /** FR-2.8: sets how much of a task was done, 0 to 100. Not offered for a day still to come. */
  onSetDone?: (task: DayTask, pct: number) => void;
  /** FR-13.2: fills in a gap that has passed. */
  onGapClick?: (gap: Gap) => void;
  /** FR-13.3: opens the Unknown time screen for the day. */
  onOpenUnknown?: () => void;
}

/**
 * FR-9.1, FR-9.11: the day so far as a thin bar, with the list of its parts and their times under
 * it. Unknown there opens the Unknown time screen (FR-13.3).
 */
function DaySplit({ rows, futureMin, onOpenUnknown }: { rows: SplitRow[]; futureMin: number; onOpenUnknown?: () => void }) {
  return (
    <div className="day-split">
      <SplitBar rows={rows} futureMin={futureMin} />
      <ul className="spent-list">
        {rows.map((r) => {
          const swatch = <span className="spent-swatch" style={{ '--c': r.color } as CSSProperties} />;
          const value = <span className="spent-value">{formatDuration(r.minutes)}</span>;
          return r.key === 'unknown' && onOpenUnknown ? (
            <li key={r.key} className="unknown">
              <button type="button" className="spent-row" onClick={onOpenUnknown}>
                {swatch}
                <span className="spent-name">
                  {r.name}
                  <ChevronRightIcon />
                </span>
                {value}
              </button>
            </li>
          ) : (
            <li key={r.key} className={r.key === 'unknown' ? 'unknown' : undefined}>
              {swatch}
              <span className="spent-name">{r.name}</span>
              {value}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DayView({
  date,
  tasks,
  totals,
  labels,
  isToday,
  elapsedMin,
  timedTaskId,
  onTaskClick,
  onTaskLongPress,
  onStart,
  onSetDone,
  onGapClick,
  onOpenUnknown,
}: Props) {
  // FR-9.1: the day so far: what was done, and unknown time (FR-9.11).
  const done = tasks.filter((t) => wasDone(t, totals, timedTaskId));
  const split = splitRows(timeSpent([{ date, elapsedMin, tasks: done }]), (id) => labels.byId.get(id));
  const daySplit = split.length > 0 && (
    <DaySplit rows={split} futureMin={isToday ? MINUTES_PER_DAY - elapsedMin : 0} onOpenUnknown={onOpenUnknown} />
  );
  // With no tasks, the split is still the way to the Unknown time screen, and the night's sleep there (FR-13.5).
  if (tasks.length === 0) return daySplit;

  return (
    <>
      {daySplit}
      <Timeline
        blocks={tasks}
        nowMin={elapsedMin}
        renderGap={(gap) => <GapRow gap={gap} onClick={gap.past && onGapClick ? () => onGapClick(gap) : undefined} />}
        renderBlock={(t) => {
          const label = labels.byId.get(t.labelId);
          const now = isToday && elapsedMin >= t.startMin && elapsedMin < t.endMin;
          const lengthMin = t.endMin - t.startMin;
          const onLongPress = onTaskLongPress ? () => onTaskLongPress(t) : undefined;
          const row = { startMin: t.startMin, endMin: t.endMin, name: t.name, label, highlight: now, onLongPress };
          const length = formatDuration(lengthMin);
          // FR-2.6: everyday time is only there: nothing to start, tick or complete.
          if (isSystemLabel(t.labelId)) return <TaskRow key={t.id} {...row} dimmed meta={length} />;

          const canTime = isTimed(t);
          const doneMin = (totals[t.id] ?? 0) / 60;
          const pct = pctDone(t, totals);
          const timed = timedTaskId === t.id;
          const name = taskName(t, label) ?? 'This';
          const canStart = canTime && now && onStart && !timed && pct < 100;
          // FR-7.2: time for a task with the timer, past 100% with how far; a percentage for one without (FR-2.8).
          const timeDone = canTime && doneMin > 0;
          return (
            <TaskRow
              key={t.id}
              {...row}
              meta={timeDone ? `${formatDuration(doneMin)} of ${length}${pct > 100 ? ` (${pct}%)` : ''}` : length}
              onClick={onTaskClick && (() => onTaskClick(t))}
              action={
                // FR-2.8: while the timer is on it, the timer says how much is done.
                !onSetDone || timed ? undefined : canStart ? (
                  <button type="button" className="block-play" aria-label={`Start focus on ${name}`} onClick={() => onStart(t)}>
                    <PlayIcon />
                  </button>
                ) : (
                  // All of it in one tap, or only what the timer recorded.
                  <button
                    type="button"
                    className="block-done"
                    aria-label={`${name} done`}
                    aria-pressed={pct >= 100}
                    onClick={() => onSetDone(t, pct >= 100 ? 0 : 100)}
                  >
                    <CheckIcon />
                  </button>
                )
              }
            >
              {pct > 0 && <Progress pct={pct} />}
              {pct > 0 && !canTime && <span className="done-pct">{pct}%</span>}
            </TaskRow>
          );
        }}
      />
    </>
  );
}
