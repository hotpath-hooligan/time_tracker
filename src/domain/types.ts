// Data model from docs/requirements-hld.md section 6.3.
// Times of day are minutes since midnight (0..1440).
// Dates are local "YYYY-MM-DD" strings. Timer timestamps are epoch milliseconds.

export type ISODate = string; // "YYYY-MM-DD"
export type ISODateTime = string; // full ISO timestamp

export interface Label {
  id: string;
  name: string; // unique, case-insensitive
  color: string; // hex
}

export interface Routine {
  id: string;
  name: string;
  updatedAt: ISODateTime;
}

export interface RoutineTask {
  id: string;
  routineId: string;
  labelId: string;
  startMin: number; // 0..1439
  endMin: number; // startMin < endMin <= 1440
}

export interface DayPlan {
  date: ISODate;
  routineId: string;
  appliedAt: ISODateTime;
  edited: boolean;
}

export interface DayTask {
  id: string;
  date: ISODate;
  labelId: string;
  startMin: number;
  endMin: number;
  sourceRoutineTaskId: string | null;
  updatedAt: ISODateTime;
}

export interface FocusSession {
  id: string;
  dayTaskId: string;
  date: ISODate;
  labelId: string;
  startedAt: number;
  endedAt: number;
  focusSec: number;
}

export interface Goal {
  id: string;
  labelId: string;
  targetMin: number;
  startDate: ISODate; // inclusive
  endDate: ISODate; // inclusive
}

export interface TimerSettings {
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  sessionsBeforeLongBreak: number;
}

export type BreakPhase = 'shortBreak' | 'longBreak';
/** 'ready': a break has ended and the next focus waits for the user (FR-5.7). */
export type TimerPhase = 'focus' | BreakPhase | 'ready';

export interface ActiveTimer {
  dayTaskId: string;
  phase: TimerPhase;
  phaseStartedAt: number;
  phaseLengthSec: number;
  pausedAt: number | null;
  pausedTotalMs: number;
  focusCountInCycle: number; // completed focus phases since the last long break
  // Fixed when focus starts, so the alert time and the actual break always match.
  nextBreakPhase: BreakPhase;
  nextBreakSec: number;
}

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  sessionsBeforeLongBreak: 4,
};

export const DEFAULT_ROUTINE_ID = 'default';
