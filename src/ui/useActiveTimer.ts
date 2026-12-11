import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { timer } from '../app/timerService';
import { repos } from '../db/repositories';
import { msUntilNextSecond, remainingMs } from '../domain/timer';
import type { ActiveTimer } from '../domain/types';

export interface TimerView {
  timer: ActiveTimer | null;
  remainingMs: number;
  running: boolean;
}

/**
 * Live timer state. `undefined` while loading. While a phase runs it redraws once a second,
 * just after the countdown's displayed second changes, rather than on a fixed fast interval.
 */
export function useActiveTimer(): TimerView | undefined {
  const active = useLiveQuery(() => repos.activeTimer.get(), []);
  const [now, setNow] = useState(() => Date.now());
  const running = !!active && active.phase !== 'ready' && active.pausedAt === null;
  // Paused: the countdown stands at the moment of pausing, whenever the last tick was.
  const left = active ? remainingMs(active, active.pausedAt ?? now) : 0;

  useEffect(() => {
    if (!running) return;
    const fresh = remainingMs(active, Date.now());
    if (fresh <= 0 && left <= 0) return;
    // After a start or resume, `now` is from the last tick and the countdown may show the wrong
    // second: redraw at once. Otherwise wait for the next second to change.
    const stale = Math.ceil(fresh / 1000) !== Math.ceil(left / 1000);
    const id = setTimeout(() => setNow(Date.now()), stale ? 0 : msUntilNextSecond(fresh));
    return () => clearTimeout(id);
  }, [running, left, active]);

  // Ask the service to move to the next phase when the countdown hits zero on screen.
  // Alerts also trigger this; reconcile is idempotent, so doing both is safe.
  const firedFor = useRef<number | null>(null);
  useEffect(() => {
    if (running && left === 0 && firedFor.current !== active!.phaseStartedAt) {
      firedFor.current = active!.phaseStartedAt;
      void timer.reconcile();
    }
  }, [running, left, active]);

  if (active === undefined) return undefined;
  return { timer: active, remainingMs: left, running };
}

export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PHASE_LABEL = {
  focus: 'Focus',
  shortBreak: 'Short break',
  longBreak: 'Long break',
  ready: 'Break over',
} as const;
