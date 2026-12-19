import type { CSSProperties } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useLocation } from 'react-router-dom';
import { timer } from '../../app/timerService';
import { repos } from '../../db/repositories';
import { taskName } from '../../domain/taskNames';
import { getTimerAlerts } from '../../platform';
import { useLabels } from '../../ui/common';
import { PauseIcon, PlayIcon } from '../../ui/icons';
import { formatCountdown, PHASE_LABEL, useActiveTimer } from '../../ui/useActiveTimer';

/** The running timer, small, above the tab bar on every other screen. Tap to open it. */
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
  const paused = t.pausedAt !== null;
  const elapsed = t.phase === 'ready' ? 0 : Math.min(1, Math.max(0, 1 - view.remainingMs / (t.phaseLengthSec * 1000)));

  const togglePause = () => {
    if (paused) {
      // A tap: let the alert sound play later (FR-6.4).
      getTimerAlerts().unlockSound();
      timer.resume().catch((err: unknown) => console.error(err));
    } else {
      timer.pause().catch((err: unknown) => console.error(err));
    }
  };

  return (
    <div className="timer-bar" style={{ '--c': label?.color } as CSSProperties}>
      <Link className="timer-bar-link" to={`/timer?task=${task.id}`}>
        <span className="timer-bar-text">
          <strong>{taskName(task, label)}</strong> · {PHASE_LABEL[t.phase]}
          {paused && ' (paused)'}
        </span>
        <span className="countdown-small">{t.phase === 'ready' ? 'Start next' : formatCountdown(view.remainingMs)}</span>
      </Link>
      {t.phase === 'focus' && (
        <button type="button" className="icon-button ghost" onClick={togglePause} aria-label={paused ? 'Resume' : 'Pause'}>
          {paused ? <PlayIcon /> : <PauseIcon />}
        </button>
      )}
      <span className="timer-bar-progress" style={{ width: `${elapsed * 100}%` }} aria-hidden />
    </div>
  );
}
