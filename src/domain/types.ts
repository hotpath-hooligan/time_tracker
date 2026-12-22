import { MAX_DATA_BYTES, type RecordKind } from '../../shared/protocol';
import { isSystemLabel } from './systemLabels';

// Data model from docs/requirements-hld.md section 6.3.
// Times of day are minutes since midnight (0..1440).
// Dates are local "YYYY-MM-DD" strings. Timestamps are epoch milliseconds.

export type ISODate = string; // "YYYY-MM-DD"

/** Every synced record carries the time of its last local write, for last write wins (HLD 6.11). */
export interface Synced {
  updatedAt: number;
}

export interface Label extends Synced {
  id: string; // labelIdFor(name), so two devices creating the same label agree (FR-11.6)
  name: string; // unique, case-insensitive
  color: string; // hex
}

/**
 * FR-2.6: whether a task is done by focus, from the timer or set by hand, and so counts towards goals
 * and streaks. Not with a system label, such as Sleep, nor one whose own setting was off, from when
 * each task had one (FR-2.7).
 */
export const isTracked = (task: Pick<DayTask, 'labelId' | 'tracked'>): boolean =>
  !isSystemLabel(task.labelId) && task.tracked !== false;

/** FR-2.7: Track time is off: it has no timer, and how much was done is set by hand. Never with a system label. */
export const isTimeOff = (task: Pick<DayTask, 'labelId' | 'tracked' | 'noTimer'>): boolean =>
  !isSystemLabel(task.labelId) && (task.noTimer === true || task.tracked === false);

/** FR-2.7: Track time is on, so it can have the timer. */
export const isTimed = (task: Pick<DayTask, 'labelId' | 'tracked' | 'noTimer'>): boolean =>
  isTracked(task) && !task.noTimer;

export interface DayTask extends Synced {
  id: string; // UUID. Tasks copied from a routine before routines were removed: date + ":" + routine task id
  date: ISODate;
  /** What it's called. Absent when it goes by its label's name: see taskName. */
  name?: string;
  labelId: string;
  /** FR-8.3: the goal its focus counts towards, if any. The goal may have been deleted since. Never with a system label. */
  goalId?: string;
  startMin: number;
  endMin: number;
  /**
   * FR-2.7: Track time was turned off. What was done of it is still focus, set by hand, so it counts
   * like any other. Read it with isTimed. Absent while on, and with a system label.
   */
  noTimer?: boolean;
  /**
   * Read it with isTracked. Set to false with a system label, for app versions that go by this alone,
   * and on tasks of other labels from when each task had its own setting (FR-2.7).
   */
  tracked?: boolean;
  /**
   * FR-2.7: an old untracked task that was done, wholly or partly. Absent: not done. Always set with a
   * system label, for app versions that go by it; they're done whatever it says.
   */
  done?: boolean;
  /** How much of it was done, 1 to 99, when not all of it. Read it with donePct. */
  donePct?: number;
}

export const MAX_TASK_NAME = 60;

/** FR-2.7: how much of an old untracked task was done, 0 to 100. */
export const donePct = (task: Pick<DayTask, 'done' | 'donePct'>): number => (task.done ? (task.donePct ?? 100) : 0);

/** FR-7.4: the longest a session note can be. */
export const MAX_NOTE_LENGTH = 200;

export interface FocusSession extends Synced {
  id: string;
  dayTaskId: string;
  date: ISODate;
  labelId: string;
  startedAt: number;
  endedAt: number;
  focusSec: number;
  /** FR-7.3: added by hand to make up for a missed timer. startedAt = endedAt = when it was added. */
  manual?: boolean;
  /** FR-7.4: one line about the session, such as "finished chapter 3". Absent when empty. */
  note?: string;
}

export interface Goal extends Synced {
  id: string;
  /** Absent on goals from before they had names: see goalName. */
  name?: string;
  /** The first of its labels, which gives its color. For all of them: goalLabelIds. */
  labelId: string;
  /** The rest, if any. Apart from the first so that an app from before there could be several still reads that. */
  otherLabelIds?: string[];
  /**
   * Set once the tasks that count towards it have its id (FR-8.3). Absent on goals from when their labels
   * decided that, until linkTasksToGoals has been over them.
   */
  tasksLinked?: boolean;
  /** Only on goals from before checklist items had hours: the target until every item has them (FR-8.2). */
  targetMin?: number;
  startDate: ISODate; // inclusive
  endDate: ISODate; // inclusive
  /** FR-8.6: the day it was marked complete. Absent while open. */
  completedOn?: ISODate;
  /** FR-12.7: the day every item of its checklist was ticked. Absent while any is open. */
  checklistCompletedOn?: ISODate;
}

export const MAX_GOAL_NAME = 60;

export interface TimerSettings {
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  sessionsBeforeLongBreak: number;
}

export const TIMER_SETTINGS_ID = 'timer';

/** Timer settings as stored and synced. */
export interface SettingsRecord extends TimerSettings, Synced {
  id: typeof TIMER_SETTINGS_ID;
}

export type BreakPhase = 'shortBreak' | 'longBreak';
/** 'ready': a break has ended and the next focus waits for the user (FR-5.7). */
export type TimerPhase = 'focus' | BreakPhase | 'ready';

/** Device-local, never synced (FR-11.1). */
/**
 * Where the focus cycle stands, kept apart from the timer so that stopping it or switching task
 * doesn't lose the count. Device-local, like the timer.
 */
export interface TimerCycle {
  focusCount: number; // completed focus phases since the last long break
  at: number; // epoch ms the timer's phase started; a new day starts a new cycle
}

export interface ActiveTimer {
  dayTaskId: string;
  phase: TimerPhase;
  phaseStartedAt: number;
  phaseLengthSec: number;
  pausedAt: number | null;
  pausedTotalMs: number;
  focusCountInCycle: number; // completed focus phases since the last long break (or start of day)
  // Fixed when focus starts, so the alert time and the actual break always match.
  nextBreakPhase: BreakPhase;
  nextBreakSec: number;
  /** This focus runs to the end of the task's time slot (FR-5.13). Absent on older timers. */
  usesUpTask?: boolean;
  /** When the task's time slot ends (epoch ms); a focus never runs past it (FR-5.13). */
  slotEndAt?: number;
}

// ---- Sync bookkeeping (device-local) ----

// ---- Todo lists (FR-12) and goal checklists (FR-8.4): they don't affect the plan, timer or stats ----

export const MAX_TODO_LIST_NAME = 60;
export const MAX_TODO_TEXT = 300;
/** FR-8.2: the longest one item of a goal's checklist can be planned for. */
export const MAX_ITEM_HOURS = 1000;
/** FR-12.6: characters of text in a description, not counting formatting. */
export const MAX_DESCRIPTION_LENGTH = 15_000;
/**
 * The largest a todo item may be, as JSON. The server refuses records over MAX_DATA_BYTES, and one
 * refused record would stop every other change from syncing, so this stays safely below that.
 */
export const MAX_TODO_ITEM_BYTES = MAX_DATA_BYTES - 5_536;

export interface TodoList extends Synced {
  id: string;
  name: string;
  createdAt: number;
  /** FR-12.7: the day every item was ticked. Absent while any is open. */
  completedOn?: ISODate;
}

export interface TodoItem extends Synced {
  id: string;
  listId: string; // the TodoList's id, or the Goal's id for an item of its checklist (FR-8.4)
  /** FR-8.4: the objective this is a sub-objective of, in the same checklist. Only one level deep. */
  parentId?: string;
  text: string;
  /** FR-12.6: formatted text, as the editor's HTML. Absent when empty. Only ever show it through the editor. */
  description?: string;
  /** FR-8.2: how long it should take, for an item of a goal's checklist. Absent on todo lists, and on older items. */
  durationMin?: number;
  done: boolean;
  createdAt: number;
  /** When it was ticked, for ordering the done items. null while open. */
  doneAt: number | null;
}

export { RECORD_KINDS, type RecordKind } from '../../shared/protocol';

/** A local change the server hasn't accepted yet. The value is read from the record at push time. */
export interface PendingChange {
  kind: RecordKind;
  id: string;
  updatedAt: number;
  deleted: boolean;
}

/** Remembers a deleted record, so an older remote copy can't bring it back. */
export interface Tombstone {
  kind: RecordKind;
  id: string;
  updatedAt: number;
}

export interface SyncState {
  lastRev: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  /** The last clear of all data this device has applied (FR-10.9). Missing until the server says. */
  clearedRev?: number;
}

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  sessionsBeforeLongBreak: 4,
};

/** Section 7: the allowed range of each timer setting. The Settings form and validation both use it. */
export const TIMER_SETTING_LIMITS: Record<keyof TimerSettings, { min: number; max: number }> = {
  focusMin: { min: 1, max: 120 },
  shortBreakMin: { min: 1, max: 60 },
  longBreakMin: { min: 1, max: 60 },
  sessionsBeforeLongBreak: { min: 1, max: 10 },
};
