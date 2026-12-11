import type { CSSProperties } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useLocation } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { useLabels } from '../../ui/common';
import { formatCountdown, PHASE_LABEL, useActiveTimer } from '../../ui/useActiveTimer';

export function TimerBar() {
  const { pathname } = useLocation();
  const view = useActiveTimer();
  const labels = useLabels();
  const task = useLiveQuery(
    async () => (view?.timer ? ((await repos.days.getTask(view.timer.dayTaskId)) ?? null) : null),
    [view?.timer?.dayTaskId],
  );

  if (pathname === '/timer' || !view?.timer || !task || !labels) return null;
  const t = view.timer;
  const label = labels.byId.get(task.labelId);

  return (
    <Link className="timer-bar" to={`/timer?task=${task.id}`} style={{ '--c': label?.color } as CSSProperties}>
      <span>
        <strong>{label?.name}</strong> · {PHASE_LABEL[t.phase]}
        {t.pausedAt !== null && ' (paused)'}
      </span>
      <span className="countdown-small">{t.phase === 'ready' ? 'Start next' : formatCountdown(view.remainingMs)}</span>
    </Link>
  );
}
