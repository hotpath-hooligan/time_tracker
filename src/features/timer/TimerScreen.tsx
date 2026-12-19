import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { timer } from '../../app/timerService';
import { repos } from '../../db/repositories';
import { taskName } from '../../domain/taskNames';
import { slotEndAt, slotLeftSec } from '../../domain/timer';
import { formatDuration, formatHHmm } from '../../domain/time';
import { isTimed, type DayTask } from '../../domain/types';
import { getTimerAlerts, isNative } from '../../platform';
import { webNoticeSeenPref } from '../../platform/devicePrefs';
import { errorMessage, useLabels } from '../../ui/common';
import { ChevronDownIcon, PauseIcon, PlayIcon, SelectorIcon } from '../../ui/icons';
import { Modal } from '../../ui/Modal';
import { SessionNote } from '../../ui/SessionNote';
import { TimeLog } from '../../ui/TimeLog';
import { formatCountdown, PHASE_LABEL, useActiveTimer } from '../../ui/useActiveTimer';
import { useNow } from '../../ui/useNowMin';
import { useToday } from '../../ui/useToday';
import { CycleDots } from './CycleDots';
import { SessionDone } from './SessionDone';

/** The task scheduled now, else the next one to come. */
function defaultTask(tasks: DayTask[], nowMin: number): DayTask | undefined {
  return tasks.find((t) => nowMin >= t.startMin && nowMin < t.endMin) ?? tasks.find((t) => t.startMin > nowMin);
}

const DIAL_R = 45;
const DIAL_LEN = 2 * Math.PI * DIAL_R;

/**
 * Focus mode: the timer fills the screen, with no tab bar. The ⌄ button goes back to where it was
 * opened from; the timer bar there carries on showing it.
 */
export function TimerScreen() {
  const today = useToday();
  // Redraws as time passes, so Start goes away when the selected task's slot ends (FR-5.13).
  const now = useNow();
  const nowDate = new Date(now);
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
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

  // Back to the screen the timer was opened from, or Today if it was opened directly.
  const close = () => (location.key === 'default' ? navigate('/today') : navigate(-1));
  const closeButton = (
    <button type="button" className="icon-button ghost" onClick={close} aria-label="Close timer" title="Close">
      <ChevronDownIcon />
    </button>
  );
  // The start button on Today sends { start: true }, to start focus as soon as this screen is ready.
  const startRequested = (location.state as { start?: boolean } | null)?.start === true;
  const clearStartRequest = () => navigate({ search: location.search }, { replace: true, state: null });

  if (!view || !labels || !allTasks || !totals || activeTask === undefined || !settings) return null;

  // Not everyday time (FR-2.6), nor with Track time off (FR-2.7).
  const tasks = allTasks.filter((x) => isTimed(x));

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
      <section className="timer-screen">
        <header className="timer-header">
          {closeButton}
          <h1>Timer</h1>
          <span className="timer-header-end" />
        </header>
        <p className="placeholder center">
          No tracked tasks today. <Link to="/today">Add a task</Link>.
        </p>
      </section>
    );
  }

  const isActiveTask = !!t && t.dayTaskId === selected.id;
  const label = labels.byId.get(selected.labelId);
  const lengthMin = selected.endMin - selected.startMin;
  const phase = isActiveTask ? t!.phase : null;
  const paused = isActiveTask && t!.pausedAt !== null;
  // Counts the focus running now too, so the total moves while it runs.
  const runningFocusMin =
    isActiveTask && phase === 'focus' ? Math.max(0, t!.phaseLengthSec * 1000 - view.remainingMs) / 60_000 : 0;
  const doneMin = (totals[selected.id] ?? 0) / 60 + runningFocusMin;
  // FR-5.13: the timer can't run past the end of a task's time slot.
  const leftOf = (x: DayTask) => slotLeftSec(slotEndAt(x), now);
  const leftSec = leftOf(selected);
  const slotOver = leftSec === 0;
  // Where to go next: the first later task whose slot isn't over, else any.
  const nextTask = slotOver
    ? (tasks.find((x) => x.startMin > selected.startMin && leftOf(x) > 0) ?? tasks.find((x) => leftOf(x) > 0))
    : undefined;
  const canStart = (!isActiveTask || phase === 'ready') && !slotOver;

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
    if (!isNative && !webNoticeSeenPref.get()) setShowWebNotice(true);
    await act(() => timer.start(selected.id));
  }

  const resume = () => {
    getTimerAlerts().unlockSound();
    void act(timer.resume);
  };

  const countdownMs =
    isActiveTask && phase !== 'ready' ? view.remainingMs : Math.min(settings.focusMin * 60, leftSec) * 1000;
  const waiting = !phase || phase === 'ready';
  const phaseLabel = waiting && slotOver ? 'Time slot over' : phase ? PHASE_LABEL[phase] : 'Ready to focus';
  // How much of the current phase has passed, for the ring.
  const elapsedFraction =
    isActiveTask && phase !== 'ready' ? Math.min(1, Math.max(0, 1 - view.remainingMs / (t!.phaseLengthSec * 1000))) : 0;

  // One main button, always in the same place: start, pause, resume or skip the break.
  let main: { text: string; icon?: 'play' | 'pause'; run: () => void } | null = null;
  if (canStart) main = { text: phase === 'ready' ? 'Start next focus' : 'Start focus', icon: 'play', run: () => void start() };
  else if (isActiveTask && paused) main = { text: 'Resume', icon: 'play', run: resume };
  else if (isActiveTask && phase === 'focus') main = { text: 'Pause', icon: 'pause', run: () => void act(timer.pause) };
  else if (isActiveTask && (phase === 'shortBreak' || phase === 'longBreak')) main = { text: 'Skip break', run: () => void act(timer.skipBreak) };

  return (
    <section className="timer-screen" style={{ '--c': label?.color ?? 'var(--accent)' } as CSSProperties}>
      <h1 className="sr-only">Timer</h1>
      <header className="timer-header">
        {closeButton}
        {/* The task, as a heading; the select over it changes the task (native picker). */}
        <label className="task-switch">
          <span className="dot" aria-hidden />
          <span className="task-switch-text" aria-hidden>
            <strong>{taskName(selected, label) ?? 'Unknown label'}</strong>
            <span>
              {formatHHmm(selected.startMin)}–{formatHHmm(selected.endMin)}
            </span>
          </span>
          <SelectorIcon />
          <select aria-label="Task" value={selected.id} onChange={(e) => setParams({ task: e.target.value }, { replace: true })}>
            {tasks.map((x) => (
              <option key={x.id} value={x.id}>
                {formatHHmm(x.startMin)}–{formatHHmm(x.endMin)} {taskName(x, labels.byId.get(x.labelId))}
              </option>
            ))}
          </select>
        </label>
        <span className="timer-header-end" />
      </header>

      <div className={`dial phase-${phase ?? 'idle'}`}>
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
        {isActiveTask && (phase === 'shortBreak' || phase === 'longBreak') && (
          // The break starts the moment the focus ends.
          <SessionDone key={t!.phaseStartedAt} endedAt={t!.phaseStartedAt} r={DIAL_R} />
        )}
        <span className="phase">{phaseLabel}</span>
        <span className="countdown" role="timer" aria-live="off">
          {formatCountdown(countdownMs)}
        </span>
        {paused && <span className="phase">Paused</span>}
        {isActiveTask && <CycleDots timer={t!} perCycle={settings.sessionsBeforeLongBreak} />}
      </div>

      {/* Phase changes are announced; the per-second countdown is not (NFR-9). */}
      <p className="sr-only" aria-live="polite">
        {phase ? PHASE_LABEL[phase] : ''}
      </p>

      <p className="muted center">
        {formatDuration(doneMin)} of {formatDuration(lengthMin)}
        {doneMin > lengthMin && ` (${Math.round((doneMin / lengthMin) * 100)}%)`} ·{' '}
        {/* FR-7.3: fix time the timer missed. */}
        <button className="link" onClick={() => setShowLog(true)}>
          Adjust time
        </button>
      </p>

      <div className="timer-controls">
        {main && (
          <button className="primary big" onClick={main.run}>
            {main.icon === 'play' && <PlayIcon />}
            {main.icon === 'pause' && <PauseIcon />}
            {main.text}
          </button>
        )}
        {isActiveTask && (
          <button className="ghost" onClick={() => act(timer.stop)}>
            Stop
          </button>
        )}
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
            <button className="link" onClick={() => setParams({ task: nextTask.id }, { replace: true })}>
              Go to {taskName(nextTask, labels.byId.get(nextTask.labelId))} ({formatHHmm(nextTask.startMin)})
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
          <button className="link" onClick={() => setParams({ task: t.dayTaskId }, { replace: true })}>
            Show it
          </button>
        </p>
      )}

      {error && (
        <p className="error center" role="alert">
          {error}
        </p>
      )}

      {startRequested && (
        <RunOnce
          run={() => {
            clearStartRequest();
            if (canStart) void start();
          }}
        />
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
                webNoticeSeenPref.set(true);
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

/** Runs `run` once, when it first renders (once even in StrictMode's double effects). */
function RunOnce({ run }: { run: () => void }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    run();
  });
  return null;
}
