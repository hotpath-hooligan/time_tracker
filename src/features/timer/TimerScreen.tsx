import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { timer } from '../../app/timerService';
import { repos } from '../../db/repositories';
import { slotEndAt, slotLeftSec } from '../../domain/timer';
import { formatDuration, formatHHmm } from '../../domain/time';
import { isTaskTracked, type DayTask } from '../../domain/types';
import { getTimerAlerts, isNative } from '../../platform';
import { errorMessage, useLabels } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { SessionNote } from '../../ui/SessionNote';
import { TimeLog } from '../../ui/TimeLog';
import { formatCountdown, PHASE_LABEL, useActiveTimer } from '../../ui/useActiveTimer';
import { useNow } from '../../ui/useNowMin';
import { useToday } from '../../ui/useToday';

const WEB_NOTICE_KEY = 'webTimerNoticeSeen';

/** The task scheduled now, else the next one to come. */
function defaultTask(tasks: DayTask[], nowMin: number): DayTask | undefined {
  return tasks.find((t) => nowMin >= t.startMin && nowMin < t.endMin) ?? tasks.find((t) => t.startMin > nowMin);
}

const DIAL_R = 45;
const DIAL_LEN = 2 * Math.PI * DIAL_R;

export function TimerScreen() {
  const today = useToday();
  // Redraws as time passes, so Start goes away when the selected task's slot ends (FR-5.13).
  const now = useNow();
  const nowDate = new Date(now);
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const [params, setParams] = useSearchParams();
  const view = useActiveTimer();
  const labels = useLabels();
  const allTasks = useLiveQuery(() => repos.days.listTasks(today), [today]);
  const totals = useLiveQuery(() => repos.focus.totalsForDate(today), [today]);
  // The active task may be from yesterday if a session ran past midnight (FR-5.12).
  const activeTask = useLiveQuery(
    async () => (view?.timer ? ((await repos.days.getTask(view.timer.dayTaskId)) ?? null) : null),
    [view?.timer?.dayTaskId],
  );
  const settings = useLiveQuery(() => repos.settings.getTimer(), []);
  // FR-7.4: the timer session that just ended, so a note can be added during the break.
  const afterFocus = view?.timer && view.timer.phase !== 'focus' ? view.timer : null;
  const lastSession = useLiveQuery(async () => {
    if (!afterFocus) return null;
    const sessions = await repos.focus.listForTask(afterFocus.dayTaskId);
    return sessions.filter((s) => !s.manual).sort((a, b) => b.endedAt - a.endedAt)[0] ?? null;
  }, [afterFocus?.dayTaskId, afterFocus?.phaseStartedAt]);
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [showWebNotice, setShowWebNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);

  if (!view || !labels || !allTasks || !totals || activeTask === undefined || !settings) return null;

  // FR-2.6, FR-2.7: untracked tasks (lunch, commute) can't be timed.
  const tasks = allTasks.filter((x) => isTaskTracked(x, labels.byId.get(x.labelId)));

  const t = view.timer;
  // FR-5.4: selected task = ?task param, else the active timer's task, else the task scheduled now.
  const requestedId = params.get('task');
  const selected =
    tasks.find((x) => x.id === requestedId) ??
    (t && activeTask ? activeTask : undefined) ??
    defaultTask(tasks, nowMin) ??
    tasks[0];

  if (!selected) {
    return (
      <section>
        <h1>Timer</h1>
        <p className="placeholder">
          No tracked tasks today. <Link to="/apply">Apply your routine</Link> or <Link to="/today">add a task</Link>{' '}
          to start a focus session.
        </p>
      </section>
    );
  }

  const isActiveTask = !!t && t.dayTaskId === selected.id;
  const label = labels.byId.get(selected.labelId);
  const lengthMin = selected.endMin - selected.startMin;
  const doneMin = (totals[selected.id] ?? 0) / 60;
  // FR-5.13: the timer can't run past the end of a task's time slot.
  const leftOf = (x: DayTask) => slotLeftSec(slotEndAt(x), now);
  const leftSec = leftOf(selected);
  const slotOver = leftSec === 0;
  // Where to go next: the first later task whose slot isn't over, else any.
  const nextTask = slotOver
    ? (tasks.find((x) => x.startMin > selected.startMin && leftOf(x) > 0) ?? tasks.find((x) => leftOf(x) > 0))
    : undefined;

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  async function start() {
    // Must run in the tap itself, before any await (FR-6.3).
    getTimerAlerts().unlockSound();
    if (t && !isActiveTask && t.phase !== 'ready' && !confirmSwitch) return setConfirmSwitch(true);
    setConfirmSwitch(false);
    // Ask for notification permission on first start. On the web, explain the limitation once (FR-6.3).
    await getTimerAlerts().requestPermission();
    if (!isNative && !localStorage.getItem(WEB_NOTICE_KEY)) setShowWebNotice(true);
    await act(() => timer.start(selected.id));
  }

  const phase = isActiveTask ? t!.phase : null;
  const paused = isActiveTask && t!.pausedAt !== null;
  const countdownMs =
    isActiveTask && phase !== 'ready' ? view.remainingMs : Math.min(settings.focusMin * 60, leftSec) * 1000;
  const waiting = !phase || phase === 'ready';
  const phaseLabel = waiting && slotOver ? 'Time slot over' : phase ? PHASE_LABEL[phase] : 'Ready to focus';
  // How much of the current phase has passed, for the ring.
  const elapsedFraction =
    isActiveTask && phase !== 'ready' ? Math.min(1, Math.max(0, 1 - view.remainingMs / (t!.phaseLengthSec * 1000))) : 0;

  return (
    <section className="timer-screen">
      <h1>Timer</h1>

      <label className="task-picker">
        Task
        <select value={selected.id} onChange={(e) => setParams({ task: e.target.value })}>
          {tasks.map((x) => (
            <option key={x.id} value={x.id}>
              {formatHHmm(x.startMin)}–{formatHHmm(x.endMin)} {labels.byId.get(x.labelId)?.name}
            </option>
          ))}
        </select>
      </label>

      <div className={`dial phase-${phase ?? 'idle'}`} style={{ '--c': label?.color ?? 'var(--accent)' } as CSSProperties}>
        <svg className="dial-ring" viewBox="0 0 100 100" aria-hidden>
          <circle className="dial-track" cx="50" cy="50" r={DIAL_R} />
          <circle
            className="dial-fill"
            cx="50"
            cy="50"
            r={DIAL_R}
            strokeDasharray={DIAL_LEN}
            strokeDashoffset={DIAL_LEN * (1 - elapsedFraction)}
          />
        </svg>
        <span className="phase">{phaseLabel}</span>
        <span className="countdown" role="timer" aria-live="off">
          {formatCountdown(countdownMs)}
        </span>
        {paused && <span className="phase">Paused</span>}
        {isActiveTask && phase !== 'ready' && (
          <span className="cycle">
            {/* During focus the current session isn't counted yet; during a break it is. */}
            Session {phase === 'focus' ? t!.focusCountInCycle + 1 : t!.focusCountInCycle} of{' '}
            {settings.sessionsBeforeLongBreak}
          </span>
        )}
      </div>

      {/* Phase changes are announced; the per-second countdown is not (NFR-9). */}
      <p className="sr-only" aria-live="polite">
        {phase ? PHASE_LABEL[phase] : ''}
      </p>

      <p className="muted center">
        {label?.name}: {formatDuration(doneMin)} of {formatDuration(lengthMin)} focused today
        {doneMin > lengthMin && ` (${Math.round((doneMin / lengthMin) * 100)}%)`} ·{' '}
        {/* FR-7.3: fix time the timer missed. */}
        <button className="link" onClick={() => setShowLog(true)}>
          Adjust time
        </button>
      </p>

      <div className="timer-controls">
        {(!isActiveTask || phase === 'ready') && !slotOver && (
          <button className="primary big" onClick={start}>
            {phase === 'ready' ? 'Start next focus' : 'Start focus'}
          </button>
        )}
        {isActiveTask && phase === 'focus' && !paused && <button onClick={() => act(timer.pause)}>Pause</button>}
        {isActiveTask && paused && (
          <button
            className="primary"
            onClick={() => {
              getTimerAlerts().unlockSound();
              void act(timer.resume);
            }}
          >
            Resume
          </button>
        )}
        {isActiveTask && (phase === 'shortBreak' || phase === 'longBreak') && (
          <button onClick={() => act(timer.skipBreak)}>Skip break</button>
        )}
        {isActiveTask && <button onClick={() => act(timer.stop)}>Stop</button>}
      </div>

      {isActiveTask && phase !== 'focus' && lastSession && (
        <div className="muted center">
          <SessionNote key={lastSession.id} session={lastSession} addText="Add a note about that session" />
        </div>
      )}

      {slotOver && !(isActiveTask && phase === 'focus') && (
        <p className="muted center">
          This task's time slot ended at {formatHHmm(selected.endMin)}.{' '}
          {nextTask ? (
            <button className="link" onClick={() => setParams({ task: nextTask.id })}>
              Go to {labels.byId.get(nextTask.labelId)?.name} ({formatHHmm(nextTask.startMin)})
            </button>
          ) : (
            'No other task today is still to come.'
          )}{' '}
          To keep going on this one, <Link to={`/today?edit=${selected.id}`}>make it end later</Link>.
        </p>
      )}

      {t && !isActiveTask && t.phase !== 'ready' && (
        <p className="muted center">
          A timer is running on another task.{' '}
          <button className="link" onClick={() => setParams({ task: t.dayTaskId })}>
            Show it
          </button>
        </p>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {showLog && <TimeLog task={selected} label={label} today={today} onClose={() => setShowLog(false)} />}

      {confirmSwitch && (
        <Modal title="Switch task?" onClose={() => setConfirmSwitch(false)}>
          <p>This stops the current timer. Focus time so far is saved.</p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setConfirmSwitch(false)}>Cancel</button>
            <button className="primary" onClick={start}>
              Switch
            </button>
          </div>
        </Modal>
      )}

      {showWebNotice && (
        <Modal title="Keep this page open" onClose={() => setShowWebNotice(false)}>
          <p>
            In the browser, the alert only rings while this page is open and the screen is on. The app keeps the
            screen awake while a timer runs.
          </p>
          <p className="muted">Your focus time is always recorded correctly. For alerts with the screen off, use the phone app.</p>
          <div className="actions">
            <span className="spacer" />
            <button
              className="primary"
              onClick={() => {
                localStorage.setItem(WEB_NOTICE_KEY, '1');
                setShowWebNotice(false);
              }}
            >
              OK
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
