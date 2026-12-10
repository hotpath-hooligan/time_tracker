import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { timer } from '../app/timerService';
import { repos } from '../db/repositories';
import { remainingMs } from '../domain/timer';
import type { ActiveTimer } from '../domain/types';

export interface TimerView {
  timer: ActiveTimer | null;
  remainingMs: number;
  running: boolean;
}

/** Live timer state. `undefined` while loading. Redraws 4x a second while a phase is running. */
export function useActiveTimer(): TimerView | undefined {
  const active = useLiveQuery(() => repos.activeTimer.get(), []);
  const [now, setNow] = useState(() => Date.now());
  const running = !!active && active.phase !== 'ready' && active.pausedAt === null;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  // Ask the service to move to the next phase when the countdown hits zero on screen.
  // Alerts also trigger this; reconcile is idempotent, so doing both is safe.
  const left = active ? remainingMs(active, now) : 0;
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
