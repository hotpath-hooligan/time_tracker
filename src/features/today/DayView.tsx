import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { repos } from '../../db/repositories';
import { formatDuration } from '../../domain/time';
import type { DayTask, ISODate } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { TaskRow } from '../../ui/TaskRow';

interface Props {
  date: ISODate;
  isToday: boolean;
  onTaskClick?: (task: DayTask) => void;
}

/** Minutes since local midnight, refreshed every 30 s so the "now" highlight moves. */
function useNowMin(enabled: boolean): number {
  const get = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(get);
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(get()), 30_000);
    return () => clearInterval(id);
  }, [enabled]);
  return now;
}

export function DayView({ date, isToday, onTaskClick }: Props) {
  const tasks = useLiveQuery(() => repos.days.listTasks(date), [date]);
  const totals = useLiveQuery(() => repos.focus.totalsForDate(date), [date]);
  const labels = useLabels();
  const nowMin = useNowMin(isToday);

  if (!tasks || !totals || !labels) return null;
  if (tasks.length === 0) return null;

  const scheduledMin = tasks.reduce((s, t) => s + t.endMin - t.startMin, 0);
  const focusMin = Object.values(totals).reduce((s, sec) => s + sec, 0) / 60;

  return (
    <>
      <p className="muted">
        {formatDuration(focusMin)} focused of {formatDuration(scheduledMin)} scheduled
        {scheduledMin > 0 && ` (${Math.round((focusMin / scheduledMin) * 100)}%)`}
      </p>
      <ul className="task-list">
        {tasks.map((t) => {
          const lengthMin = t.endMin - t.startMin;
          const doneMin = (totals[t.id] ?? 0) / 60;
          const pct = Math.round((doneMin / lengthMin) * 100);
          return (
            <TaskRow
              key={t.id}
              startMin={t.startMin}
              endMin={t.endMin}
              label={labels.byId.get(t.labelId)}
              highlight={isToday && nowMin >= t.startMin && nowMin < t.endMin}
              onClick={onTaskClick ? () => onTaskClick(t) : undefined}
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
