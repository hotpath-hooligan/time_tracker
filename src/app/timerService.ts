import { App as CapacitorApp } from '@capacitor/app';
import { hasCurrentDb } from '../db/current';
import { repos } from '../db/repositories';
import * as engine from '../domain/timer';
import type { ActiveTimer, BreakPhase } from '../domain/types';
import { getTimerAlerts, isNative } from '../platform';

// Stable notification ids so a reschedule replaces rather than duplicates.
const FOCUS_END_ID = 1;
const BREAK_END_ID = 2;

const BREAK_NAME: Record<BreakPhase, string> = { shortBreak: 'short break', longBreak: 'long break' };

let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs one timer action at a time. Each action reads the latest state from the database,
 * applies an engine function, commits, then reschedules alerts. Serialising prevents a double
 * tap (or a resume racing a button press) from saving the same focus session twice.
 */
type Action = (
  t: ActiveTimer | null,
  now: number,
  /** Sessions the catch-up just produced, not yet saved. */
  pending: engine.NewFocusSession[],
) => engine.TimerUpdate | null | Promise<engine.TimerUpdate | null>;

function run(action: Action): Promise<void> {
  const next = queue.then(async () => {
    // Signed out: there's no account database, so nothing to do (listeners stay registered).
    if (!hasCurrentDb()) return;
    const current = await repos.activeTimer.get();
    const now = Date.now();
    // Always bring the state up to date first, so actions apply to the real current phase.
    const caughtUp = current ? engine.reconcile(current, now) : { timer: null, sessions: [] };
    const update = (await action(caughtUp.timer, now, caughtUp.sessions)) ?? { timer: caughtUp.timer, sessions: [] };
    const saved = await repos.activeTimer.commit(update.timer, [...caughtUp.sessions, ...update.sessions]);
    await scheduleAlerts(saved);
  });
  queue = next.catch((err) => console.error('Timer action failed', err));
  return next;
}

async function scheduleAlerts(t: ActiveTimer | null) {
  const alerts = getTimerAlerts();
  await alerts.cancelAll();
  if (!t) return;

  const task = await repos.days.getTask(t.dayTaskId);
  const labelName = (task && (await repos.labels.list()).find((l) => l.id === task.labelId)?.name) ?? 'your task';
  const now = Date.now();

  await alerts.schedule(
    engine
      .upcomingAlerts(t)
      .filter((a) => a.at > now)
      .map((a) =>
        a.kind === 'focusEnd'
          ? {
              id: FOCUS_END_ID,
              at: a.at,
              title: 'Focus complete',
              body: t.usesUpTask
                ? `${labelName}'s planned time is done. Time for a ${BREAK_NAME[a.phase]}.`
                : `Time for a ${BREAK_NAME[a.phase]}. ${labelName} session saved.`,
            }
          : {
              id: BREAK_END_ID,
              at: a.at,
              title: 'Break over',
              body: t.usesUpTask ? 'Time to move on to your next task.' : `Ready for the next ${labelName} session?`,
            },
      ),
  );
}

export const timer = {
  /**
   * Starts focus on a task. Continues the cycle if the same task is in the ready phase. The focus
   * is cut short to the task's planned time left, and refused when none is left (FR-5.13).
   */
  start: (dayTaskId: string) =>
    repos.settings.getTimer().then((settings) =>
      run(async (t, now, pending) => {
        const task = await repos.days.getTask(dayTaskId);
        if (!task) throw new Error('This task no longer exists.');
        const focused = [...(await repos.focus.listForTask(dayTaskId)), ...pending]
          .filter((s) => s.dayTaskId === dayTaskId)
          .reduce((sum, s) => sum + s.focusSec, 0);
        const leftSec = engine.plannedLeftSec(task, focused);
        // Checked before anything changes, so a refused start leaves another task's timer running.
        if (leftSec === 0) throw new engine.NoPlannedTimeLeftError();
        // Switching tasks mid-focus saves the partial session first (FR-5.5).
        const stopped = t && t.dayTaskId !== dayTaskId ? engine.stop(t, now) : { sessions: [] };
        const previous = t?.phase === 'ready' ? t : null;
        return { timer: engine.startFocus(dayTaskId, settings, now, previous, leftSec), sessions: stopped.sessions };
      }),
    ),
  pause: () => run((t, now) => (t ? { timer: engine.pause(t, now), sessions: [] } : null)),
  resume: () => run((t, now) => (t ? { timer: engine.resume(t, now), sessions: [] } : null)),
  stop: () => run((t, now) => (t ? engine.stop(t, now) : null)),
  skipBreak: () => run((t, now) => (t ? { timer: engine.skipBreak(t, now), sessions: [] } : null)),
  /** Catches up after the app was closed or in the background (HLD 6.5). */
  reconcile: () => run(() => null),
};

let initialised = false;

/**
 * Call after an account's database is opened. Reconciles now; the first call also registers
 * reconciling on resume and whenever an alert fires in the foreground.
 */
export function initTimer() {
  void timer.reconcile();
  if (initialised) return;
  initialised = true;

  getTimerAlerts().onForegroundAlert(() => void timer.reconcile());

  if (isNative) {
    void CapacitorApp.addListener('resume', () => void timer.reconcile());
  } else {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void timer.reconcile();
    });
  }
}

/** On sign-out: the timer belonged to that account, so its alerts must not fire. */
export function cancelTimerAlerts(): Promise<void> {
  const next = queue.then(() => getTimerAlerts().cancelAll());
  queue = next.catch((err) => console.error('Cancelling alerts failed', err));
  return next;
}
