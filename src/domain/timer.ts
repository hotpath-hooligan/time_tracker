// Pomodoro timer engine (HLD 6.4, 6.5). Pure functions over ActiveTimer and a `now` timestamp.
// Correctness never depends on a ticking interval: everything is computed from stored timestamps,
// so the result is the same whether the app ran the whole time or was killed and reopened.

import type { ActiveTimer, BreakPhase, FocusSession, TimerSettings } from './types';

export type NewFocusSession = Omit<FocusSession, 'id' | 'date' | 'labelId' | 'updatedAt'>;

export interface TimerUpdate {
  /** Next state, or null when the timer stops. */
  timer: ActiveTimer | null;
  /** Focus sessions to save (FR-5.8, FR-5.9). */
  sessions: NewFocusSession[];
}

/**
 * How long until a countdown showing whole seconds (rounded up) next changes: the time to the
 * next whole-second boundary of `remaining`, plus a few ms so the tick lands just past it.
 */
export function msUntilNextSecond(remaining: number): number {
  if (remaining <= 0) return 0;
  return (remaining % 1000 || 1000) + 5;
}

/** Active (non-paused) time elapsed in the current phase, in ms. */
export function elapsedMs(t: ActiveTimer, now: number): number {
  const pausedNow = t.pausedAt !== null ? now - t.pausedAt : 0;
  return Math.max(0, now - t.phaseStartedAt - t.pausedTotalMs - pausedNow);
}

export function remainingMs(t: ActiveTimer, now: number): number {
  if (t.phase === 'ready') return 0;
  return Math.max(0, t.phaseLengthSec * 1000 - elapsedMs(t, now));
}

/** Wall-clock time the current phase ends, assuming it stays running. */
export function phaseEndAt(t: ActiveTimer): number {
  return t.phaseStartedAt + t.pausedTotalMs + t.phaseLengthSec * 1000;
}

function breakAfter(focusCountAfter: number, s: TimerSettings): { phase: BreakPhase; sec: number } {
  return focusCountAfter % s.sessionsBeforeLongBreak === 0
    ? { phase: 'longBreak', sec: s.longBreakMin * 60 }
    : { phase: 'shortBreak', sec: s.shortBreakMin * 60 };
}

/** Less than this much planned time left counts as none: a focus that short isn't worth starting. */
export const MIN_FOCUS_SEC = 60;

/**
 * FR-5.13. Planned focus time a task has left, in seconds: its scheduled length minus the focus
 * already recorded on it (timer and added by hand). 0 once less than MIN_FOCUS_SEC is left.
 */
export function plannedLeftSec(task: { startMin: number; endMin: number }, focusedSec: number): number {
  const left = (task.endMin - task.startMin) * 60 - focusedSec;
  return left >= MIN_FOCUS_SEC ? left : 0;
}

export class NoPlannedTimeLeftError extends Error {
  constructor() {
    super("This task's planned time is used up. Move on to another task, or make this one longer in the day editor.");
    this.name = 'NoPlannedTimeLeftError';
  }
}

/**
 * Starts a focus phase. Pass `previous` to continue a cycle from the ready phase. The focus is
 * cut short to `leftSec`, the task's planned time left (FR-5.13); with none left it throws.
 */
export function startFocus(
  dayTaskId: string,
  settings: TimerSettings,
  now: number,
  previous?: ActiveTimer | null,
  leftSec = Infinity,
): ActiveTimer {
  if (leftSec < MIN_FOCUS_SEC) throw new NoPlannedTimeLeftError();
  const focusCountInCycle = previous?.dayTaskId === dayTaskId ? previous.focusCountInCycle : 0;
  const next = breakAfter(focusCountInCycle + 1, settings);
  const fullSec = settings.focusMin * 60;
  return {
    dayTaskId,
    phase: 'focus',
    phaseStartedAt: now,
    phaseLengthSec: Math.min(fullSec, leftSec),
    usesUpTask: leftSec <= fullSec,
    pausedAt: null,
    pausedTotalMs: 0,
    focusCountInCycle,
    nextBreakPhase: next.phase,
    nextBreakSec: next.sec,
  };
}

export function pause(t: ActiveTimer, now: number): ActiveTimer {
  if (t.pausedAt !== null || t.phase === 'ready') return t;
  return { ...t, pausedAt: now };
}

export function resume(t: ActiveTimer, now: number): ActiveTimer {
  if (t.pausedAt === null) return t;
  return { ...t, pausedTotalMs: t.pausedTotalMs + (now - t.pausedAt), pausedAt: null };
}

/** Stop (FR-5.9). Saves partial focus time if stopped during focus. */
export function stop(t: ActiveTimer, now: number): TimerUpdate {
  const sessions: NewFocusSession[] = [];
  if (t.phase === 'focus') {
    const focusSec = Math.floor(Math.min(elapsedMs(t, now), t.phaseLengthSec * 1000) / 1000);
    if (focusSec > 0) {
      sessions.push({ dayTaskId: t.dayTaskId, startedAt: t.phaseStartedAt, endedAt: Math.min(now, phaseEndAt(t)), focusSec });
    }
  }
  return { timer: null, sessions };
}

export function skipBreak(t: ActiveTimer, now: number): ActiveTimer {
  if (t.phase !== 'shortBreak' && t.phase !== 'longBreak') return t;
  return toReady(t, now);
}

function toReady(t: ActiveTimer, at: number): ActiveTimer {
  return {
    ...t,
    phase: 'ready',
    phaseStartedAt: at,
    phaseLengthSec: 0,
    pausedAt: null,
    pausedTotalMs: 0,
    focusCountInCycle: t.phase === 'longBreak' ? 0 : t.focusCountInCycle,
  };
}

/**
 * HLD 6.5. Moves through every phase that has ended by `now`:
 * focus -> break (auto, FR-5.7) -> ready. A completed focus session ends at its scheduled end,
 * so time after the alert is not credited. A paused phase never ends.
 */
export function reconcile(t: ActiveTimer, now: number): TimerUpdate {
  const sessions: NewFocusSession[] = [];
  let cur = t;

  for (;;) {
    if (cur.phase === 'ready' || cur.pausedAt !== null || remainingMs(cur, now) > 0) break;
    const endAt = phaseEndAt(cur);

    if (cur.phase === 'focus') {
      sessions.push({ dayTaskId: cur.dayTaskId, startedAt: cur.phaseStartedAt, endedAt: endAt, focusSec: cur.phaseLengthSec });
      cur = {
        ...cur,
        phase: cur.nextBreakPhase,
        phaseStartedAt: endAt,
        phaseLengthSec: cur.nextBreakSec,
        pausedAt: null,
        pausedTotalMs: 0,
        focusCountInCycle: cur.focusCountInCycle + 1,
      };
    } else {
      cur = toReady(cur, endAt);
    }
  }

  return { timer: cur, sessions };
}

/**
 * Alerts to schedule for the current state (FR-6.1). During focus, both the focus end and the
 * following break end are scheduled, so both ring even if the app is never reopened.
 */
export function upcomingAlerts(t: ActiveTimer): { kind: 'focusEnd' | 'breakEnd'; at: number; phase: BreakPhase }[] {
  if (t.pausedAt !== null || t.phase === 'ready') return [];
  const end = phaseEndAt(t);
  if (t.phase === 'focus') {
    return [
      { kind: 'focusEnd', at: end, phase: t.nextBreakPhase },
      { kind: 'breakEnd', at: end + t.nextBreakSec * 1000, phase: t.nextBreakPhase },
    ];
  }
  return [{ kind: 'breakEnd', at: end, phase: t.phase }];
}
