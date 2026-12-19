// Pomodoro timer engine (HLD 6.4, 6.5). Pure functions over ActiveTimer and a `now` timestamp.
// Correctness never depends on a ticking interval: everything is computed from stored timestamps,
// so the result is the same whether the app ran the whole time or was killed and reopened.

import { toISODate } from './time';
import type { ActiveTimer, BreakPhase, FocusSession, ISODate, TimerCycle, TimerSettings } from './types';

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

/** Less than this much of the slot left counts as none: a focus that short isn't worth starting. */
export const MIN_FOCUS_SEC = 60;

/** When a day task's time slot ends, in local time (epoch ms). An end of 24:00 is the next midnight. */
export function slotEndAt(task: { date: ISODate; endMin: number }): number {
  const [y, m, d] = task.date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, task.endMin).getTime();
}

/** FR-5.13. Whole seconds left in the slot at `now`; 0 once under MIN_FOCUS_SEC are left. */
export function slotLeftSec(endAt: number, now: number): number {
  const left = Math.floor((endAt - now) / 1000);
  return left >= MIN_FOCUS_SEC ? left : 0;
}

export class SlotOverError extends Error {
  constructor() {
    super("This task's time slot is over. Move on to another task, or make this one end later in the day editor.");
    this.name = 'SlotOverError';
  }
}

/**
 * Where a timer leaves the cycle. A focus under way doesn't count yet, and a break counts as
 * over, as if skipped: after a long break the cycle starts again.
 */
export function cycleOf(t: ActiveTimer): TimerCycle {
  return { focusCount: t.phase === 'longBreak' ? 0 : t.focusCountInCycle, at: t.phaseStartedAt };
}

/**
 * FR-5.14: how many of the `perCycle` sessions up to the long break are done. All of them during
 * the long break, and none once it's over.
 */
export function sessionsDone(t: Pick<ActiveTimer, 'phase' | 'focusCountInCycle'>, perCycle: number): number {
  const done = t.focusCountInCycle % perCycle;
  return done === 0 && (t.phase === 'shortBreak' || t.phase === 'longBreak') ? perCycle : done;
}

/**
 * Completed focus phases a new focus follows on from. The cycle carries on across stops and task
 * switches, but not into a new day: the first focus of the day starts a fresh cycle.
 */
export function focusCountToContinue(cycle: TimerCycle | null | undefined, now: number): number {
  if (!cycle || toISODate(new Date(cycle.at)) !== toISODate(new Date(now))) return 0;
  return cycle.focusCount;
}

/**
 * Starts a focus phase, after `focusCountInCycle` completed ones in the cycle. The focus is cut
 * short at `slotEnd`, when the task's time slot ends (FR-5.13); with under a minute left it throws.
 */
export function startFocus(
  dayTaskId: string,
  settings: TimerSettings,
  now: number,
  focusCountInCycle = 0,
  slotEnd = Infinity,
): ActiveTimer {
  const leftSec = slotLeftSec(slotEnd, now);
  if (leftSec === 0) throw new SlotOverError();
  const next = breakAfter(focusCountInCycle + 1, settings);
  const fullSec = settings.focusMin * 60;
  return {
    dayTaskId,
    phase: 'focus',
    phaseStartedAt: now,
    phaseLengthSec: Math.min(fullSec, leftSec),
    usesUpTask: leftSec <= fullSec,
    ...(Number.isFinite(slotEnd) && { slotEndAt: slotEnd }),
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

/**
 * A pause can't carry a focus past the end of its slot (FR-5.13): the focus is shortened to end
 * there, or, if the slot is already over, to end now, so the next reconcile saves it.
 */
export function resume(t: ActiveTimer, now: number): ActiveTimer {
  if (t.pausedAt === null) return t;
  const resumed = { ...t, pausedTotalMs: t.pausedTotalMs + (now - t.pausedAt), pausedAt: null };
  if (resumed.phase !== 'focus' || resumed.slotEndAt === undefined) return resumed;
  const slotLeftMs = Math.max(0, resumed.slotEndAt - now);
  if (remainingMs(resumed, now) <= slotLeftMs) return resumed;
  return {
    ...resumed,
    phaseLengthSec: Math.floor((elapsedMs(resumed, now) + slotLeftMs) / 1000),
    usesUpTask: true,
  };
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
    focusCountInCycle: cycleOf(t).focusCount,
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
      // A focus resumed after its slot ended can be cut to nothing (see resume).
      if (cur.phaseLengthSec > 0) {
        sessions.push({ dayTaskId: cur.dayTaskId, startedAt: cur.phaseStartedAt, endedAt: endAt, focusSec: cur.phaseLengthSec });
      }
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
