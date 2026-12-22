import { format, parseISO } from 'date-fns';
import { groupItems, isChecklistDone } from '../domain/checklist';
import { goalLabelIds } from '../domain/goals';
import { labelIdFor, MAX_LABEL_LENGTH } from '../domain/ids';
import { isSystemLabel, SYSTEM_LABELS } from '../domain/systemLabels';
import { taskName } from '../domain/taskNames';
import type { NewFocusSession } from '../domain/timer';
import { shiftDate } from '../domain/focusHistory';
import {
  findOverlap,
  formatHHmm,
  isValidRange,
  MINUTES_PER_DAY,
  splitAtMidnight,
  toISODate,
  type TimeRange,
} from '../domain/time';
import { dayElapsedMin } from '../domain/timeline';
import {
  DEFAULT_TIMER_SETTINGS,
  donePct,
  isTimed,
  isTracked,
  MAX_GOAL_NAME,
  MAX_ITEM_HOURS,
  MAX_NOTE_LENGTH,
  MAX_TASK_NAME,
  MAX_TODO_ITEM_BYTES,
  MAX_TODO_LIST_NAME,
  MAX_TODO_TEXT,
  TIMER_SETTING_LIMITS,
  TIMER_SETTINGS_ID,
  type ActiveTimer,
  type DayTask,
  type FocusSession,
  type Goal,
  type ISODate,
  type Label,
  type SettingsRecord,
  type TimerCycle,
  type TimerSettings,
  type TodoItem,
  type TodoList,
} from '../domain/types';
import { currentDb } from './current';
import { SINGLETON_KEY, type TimeTrackerDB } from './schema';
import { deleteTracked, putTracked } from './tracking';

export class ValidationError extends Error {}

const newId = () => crypto.randomUUID();

function assertRange(r: TimeRange) {
  if (!isValidRange(r)) throw new ValidationError('End time must be after start time on the same day');
}

type Input<T> = Omit<T, 'updatedAt'>;

/** What the user sets on a task. The rest follows from its label (FR-2.6) and what was done. */
type TaskInput = Pick<DayTask, 'date' | 'name' | 'labelId' | 'goalId' | 'noTimer' | 'startMin' | 'endMin'> & { id?: string };

/** Past this many tasks, reading every session once is quicker than looking up each task's. */
const MANY_TASKS = 1000;

/** How many of the latest tasks to look through for names to suggest (FR-4.5): some months of them. */
const LATEST_TASKS = 1000;

const formatDateShort = (date: ISODate) => format(parseISO(date), 'EEE d MMM');

/**
 * Pass a database (tests) or a getter for the signed-in account's database (the app).
 * All synced writes go through putTracked/deleteTracked, so each transaction must include
 * pendingChanges and tombstones; `tracked()` adds them.
 */
export function createRepositories(source: TimeTrackerDB | (() => TimeTrackerDB)) {
  const getDb = typeof source === 'function' ? source : () => source;
  const tracked = (db: TimeTrackerDB, ...tables: import('dexie').Table[]) => [...tables, db.pendingChanges, db.tombstones];

  // ---- Labels (FR-2.4, FR-2.5) ----
  const labels = {
    list: () => getDb().labels.orderBy('name').toArray(),

    async create(name: string, color: string): Promise<Label> {
      const db = getDb();
      const trimmed = name.trim();
      if (!trimmed) throw new ValidationError('Label name is required');
      if (trimmed.length > MAX_LABEL_LENGTH) throw new ValidationError(`Label name must be ${MAX_LABEL_LENGTH} characters or fewer`);
      const id = labelIdFor(trimmed);
      return db.transaction('rw', tracked(db, db.labels), async () => {
        const clash = (await db.labels.get(id)) ?? SYSTEM_LABELS.find((l) => l.id === id);
        if (clash) throw new ValidationError(`Label "${clash.name}" already exists`);
        const [label] = await putTracked<Label>(db, 'label', [{ id, name: trimmed, color }]);
        return label;
      });
    },
  };

  // ---- Day tasks (FR-4) ----
  const dayTables = (db: TimeTrackerDB) => tracked(db, db.dayTasks, db.focusSessions, db.activeTimer);

  const days = {
    listTasks: (date: ISODate) => getDb().dayTasks.where('date').equals(date).sortBy('startMin'),

    getTask: (id: string) => getDb().dayTasks.get(id),

    /** The first day with anything on it. undefined when there's none. */
    firstDate: async (): Promise<ISODate | undefined> => (await getDb().dayTasks.orderBy('date').first())?.date,

    /** All day tasks from `from` to `to`, inclusive. */
    listTasksBetween: (from: ISODate, to: ISODate) =>
      getDb().dayTasks.where('date').between(from, to, true, true).toArray(),

    /** A label's day tasks from `from` to `to`, inclusive, tracked or not. */
    listForLabel: (labelId: string, from: ISODate, to: ISODate) =>
      getDb().dayTasks.where('[labelId+date]').between([labelId, from], [labelId, to], true, true).toArray(),

    /** The day tasks put towards a goal (FR-8.3) from `from` to `to`, inclusive, tracked or not. */
    listForGoal: (goalId: string, from: ISODate, to: ISODate) =>
      getDb().dayTasks.where('[goalId+date]').between([goalId, from], [goalId, to], true, true).toArray(),

    /** FR-4.5: the latest tasks, by their own time, latest first. */
    listLatest: async (): Promise<DayTask[]> =>
      (await getDb().dayTasks.orderBy('date').reverse().limit(LATEST_TASKS).toArray()).sort(
        (a, b) => b.date.localeCompare(a.date) || b.startMin - a.startMin,
      ),

    /**
     * FR-4.1, FR-4.3: add or edit a task on one day. Label changes move focus time with it.
     * FR-4.4: a task that runs past midnight is saved as two tasks, this day's part and the next
     * day's, in one transaction: if either part overlaps another task, neither is saved.
     * FR-13.4: with `filled`, a new task says how unknown time was spent, so what has passed of it is done.
     * Returns this day's task.
     */
    async saveTask(input: TaskInput, { filled = false } = {}) {
      const split = splitAtMidnight(input);
      const thisDay = split ? { ...input, ...split.thisDay } : input;
      assertRange(thisDay);
      const db = getDb();
      return db.transaction('rw', [...dayTables(db), db.labels], async () => {
        const task = await putDayTask(db, thisDay, filled, (clash) => `Overlaps ${clash} on this day`);
        if (split?.nextDay) {
          const nextDate = shiftDate(input.date, 1);
          const { name, labelId, goalId, noTimer } = input;
          const nextPart = { date: nextDate, name, labelId, goalId, noTimer, ...split.nextDay };
          await putDayTask(
            db,
            nextPart,
            filled,
            (clash) => `The part after midnight overlaps ${clash} on ${formatDateShort(nextDate)}`,
          );
        }
        return task;
      });
    },

    /**
     * FR-2.8: sets how much of a task was done, 0 to 100, as focus added by hand on top of what it has
     * from the timer, which is the least it can be. Returns what it then is. Does nothing if it was
     * deleted, or has a system label by now.
     */
    async setDonePct(id: string, pct: number): Promise<number | undefined> {
      if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new ValidationError('Must be 0 to 100%');
      const db = getDb();
      return db.transaction('rw', tracked(db, db.dayTasks, db.focusSessions), async () => {
        const task = await db.dayTasks.get(id);
        if (!task || isSystemLabel(task.labelId)) return;
        if (isTracked(task)) {
          const lengthSec = (task.endMin - task.startMin) * 60;
          return Math.round(((await setFocusSec(db, task, Math.round((lengthSec * pct) / 100))) / lengthSec) * 100);
        }
        if (donePct(task) === pct) return pct;
        const { done: _done, donePct: _pct, ...rest } = task;
        await putTracked<DayTask>(db, 'dayTask', [{ ...rest, ...doneFields(pct) }]);
        return pct;
      });
    },

    /** FR-4.2: deletes the task and its focus sessions. Caller confirms first. */
    deleteTask(id: string) {
      const db = getDb();
      return db.transaction('rw', dayTables(db), async () => {
        if (!(await db.dayTasks.get(id))) return;
        const sessionIds = (await db.focusSessions.where('dayTaskId').equals(id).primaryKeys()) as string[];
        await deleteTracked(db, 'focusSession', sessionIds);
        await deleteTracked(db, 'dayTask', [id]);
        await clearTimerFor(db, [id]);
      });
    },
  };

  /** FR-2.7: how much of an old untracked task was done, as stored: nothing at 0%, and no percentage at 100%. */
  const doneFields = (pct: number): Pick<DayTask, 'done' | 'donePct'> =>
    pct === 0 ? {} : pct === 100 ? { done: true } : { done: true, donePct: pct };

  /** How much of a task's slot has passed, in minutes. */
  function passedMin({ date, startMin, endMin }: Pick<DayTask, 'date' | 'startMin' | 'endMin'>): number {
    const now = new Date();
    const elapsedMin = dayElapsedMin(date, toISODate(now), now.getHours() * 60 + now.getMinutes());
    return Math.max(0, Math.min(endMin, elapsedMin) - startMin);
  }

  /** FR-7.3: focus added by hand to a task. */
  const manualSession = (task: DayTask, focusSec: number, note = ''): Input<FocusSession> => {
    const now = Date.now();
    return {
      id: newId(),
      dayTaskId: task.id,
      date: task.date,
      labelId: task.labelId,
      startedAt: now,
      endedAt: now,
      focusSec,
      manual: true,
      ...(note && { note }),
    };
  };

  /**
   * FR-2.8: makes a task's focus `focusSec` in all, with one session added by hand for what the rest
   * don't cover. It replaces any others added by hand, unless they have a note: those say something.
   * Returns its focus then, which is more if the rest already come to more.
   */
  async function setFocusSec(db: TimeTrackerDB, task: DayTask, focusSec: number): Promise<number> {
    const sessions = await db.focusSessions.where('dayTaskId').equals(task.id).toArray();
    const isPlain = (s: FocusSession) => s.manual === true && !s.note;
    const [plain, ...extra] = sessions.filter(isPlain);
    const restSec = focusSec - sessions.filter((s) => !isPlain(s)).reduce((sum, s) => sum + s.focusSec, 0);
    if (restSec > 0) {
      const session = plain ? { ...plain, focusSec: restSec } : manualSession(task, restSec);
      await putTracked<FocusSession>(db, 'focusSession', [session]);
    } else if (plain) extra.push(plain);
    await deleteTracked(db, 'focusSession', extra.map((s) => s.id));
    return focusSec + Math.max(0, -restSec);
  }

  /** FR-2.1: '' when it has none of its own. Its label's name isn't one: it goes by that anyway. */
  function checkTaskName(name = '', labelId: string): string {
    const clean = name.replace(/\s+/g, ' ').trim();
    if (clean.length > MAX_TASK_NAME) throw new ValidationError(`Keep the name to ${MAX_TASK_NAME} characters`);
    return labelIdFor(clean) === labelId ? '' : clean;
  }

  async function putDayTask(
    db: TimeTrackerDB,
    { id, date, name, labelId, goalId, noTimer, startMin, endMin }: TaskInput,
    filled: boolean,
    /** Gets the clashing task as "LLD 00:00–02:00", so the user knows what to move. */
    overlapMessage: (clash: string) => string,
  ) {
    const slot = { date, labelId, startMin, endMin };
    const others = (await db.dayTasks.where('date').equals(date).toArray()).filter((t) => t.id !== id);
    const clash = findOverlap(slot, others);
    if (clash) {
      const clashName = taskName(clash, await db.labels.get(clash.labelId)) ?? 'a task';
      throw new ValidationError(overlapMessage(`${clashName} ${formatHHmm(clash.startMin)}–${formatHHmm(clash.endMin)}`));
    }
    const existing = id ? await db.dayTasks.get(id) : undefined;
    const system = SYSTEM_LABELS.find((l) => l.id === labelId);
    // FR-2.7: an old untracked task stays as it was until its label changes or Track time is turned on.
    const oldUntracked = !system && noTimer && existing?.tracked === false && existing.labelId === labelId;
    if (noTimer && existing && isTimed(existing)) await assertNoTimer(db, existing);
    if (system) {
      if (existing && isTracked(existing)) await dropFocus(db, existing);
      // Stored, and so synced, once a task has it.
      if (!(await db.labels.get(labelId))) await putTracked<Label>(db, 'label', [system]);
    }
    const untracked = system
      ? { tracked: false, done: true }
      : oldUntracked
        ? { tracked: false, ...doneFields(donePct(existing)) }
        : noTimer
          ? { noTimer }
          : {};
    const ownName = checkTaskName(name, labelId);
    const details = { ...(ownName && { name: ownName }), ...(goalId && !system && { goalId }) };
    const [task] = await putTracked<DayTask>(db, 'dayTask', [{ ...slot, ...details, id: id ?? newId(), ...untracked }]);
    if (existing && existing.labelId !== task.labelId) {
      const sessions = await db.focusSessions.where('dayTaskId').equals(task.id).toArray();
      await putTracked<FocusSession>(db, 'focusSession', sessions.map((s) => ({ ...s, labelId: task.labelId })));
    }
    if (isTracked(task)) {
      // Time that was done without focus still is, as focus: filled-in time (FR-13.4), and time that had
      // a system label or was untracked.
      const pct = !existing ? (filled ? 100 : 0) : isSystemLabel(existing.labelId) ? 100 : isTracked(existing) ? 0 : donePct(existing);
      const doneSec = Math.round((passedMin(task) * 60 * pct) / 100);
      if (doneSec > 0) await setFocusSec(db, task, doneSec);
    }
    return task;
  }

  /**
   * FR-2.6: a task with a system label has no focus. Removes what the tick or slider set, and refuses
   * if there's more: time from the timer, or with a note, isn't dropped without asking.
   */
  async function dropFocus(db: TimeTrackerDB, task: DayTask) {
    await assertNoTimer(db, task);
    await setFocusSec(db, task, 0);
    if ((await db.focusSessions.where('dayTaskId').equals(task.id).count()) > 0) {
      throw new ValidationError('This has focus time recorded. Remove it in the time log first');
    }
  }

  async function assertNoTimer(db: TimeTrackerDB, task: DayTask) {
    if ((await db.activeTimer.get(SINGLETON_KEY))?.dayTaskId === task.id) throw new ValidationError('Stop the timer first');
  }

  /** A running timer on a deleted task would ring for nothing, so remove it too. */
  async function clearTimerFor(db: TimeTrackerDB, taskIds: string[]) {
    const timer = await db.activeTimer.get(SINGLETON_KEY);
    if (timer && taskIds.includes(timer.dayTaskId)) await db.activeTimer.delete(SINGLETON_KEY);
  }

  // ---- Focus sessions (FR-5, FR-7) ----
  /** FR-7.4: trimmed to one line; '' means no note. */
  function checkNote(note: string): string {
    const clean = note.replace(/\s+/g, ' ').trim();
    if (clean.length > MAX_NOTE_LENGTH) throw new ValidationError(`Keep the note to ${MAX_NOTE_LENGTH} characters`);
    return clean;
  }

  const focus = {
    async add(s: Omit<Input<FocusSession>, 'id'>) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.focusSessions), async () => {
        const [session] = await putTracked<FocusSession>(db, 'focusSession', [{ ...s, id: newId() }]);
        return session;
      });
    },

    listForTask: (dayTaskId: string) => getDb().focusSessions.where('dayTaskId').equals(dayTaskId).toArray(),

    listForTasks: (dayTaskIds: string[]) => getDb().focusSessions.where('dayTaskId').anyOf(dayTaskIds).toArray(),

    /** Every focus session dated `from` to `to`, inclusive. A session's date is its task's date. */
    async listBetween(from: ISODate, to: ISODate): Promise<FocusSession[]> {
      const db = getDb();
      const taskIds = (await db.dayTasks.where('date').between(from, to, true, true).primaryKeys()) as string[];
      if (taskIds.length <= MANY_TASKS) return db.focusSessions.where('dayTaskId').anyOf(taskIds).toArray();
      const inRange = new Set(taskIds);
      return (await db.focusSessions.toArray()).filter((s) => inRange.has(s.dayTaskId));
    },

    /** Focus seconds per day task on one date (FR-7.1). Tasks with no sessions are absent. */
    async totalsForDate(date: ISODate): Promise<Record<string, number>> {
      const db = getDb();
      const taskIds = (await db.dayTasks.where('date').equals(date).primaryKeys()) as string[];
      const sessions = await db.focusSessions.where('dayTaskId').anyOf(taskIds).toArray();
      const totals: Record<string, number> = {};
      for (const s of sessions) totals[s.dayTaskId] = (totals[s.dayTaskId] ?? 0) + s.focusSec;
      return totals;
    },

    /**
     * FR-7.3: add time missed by the timer, on today or a past day. `today` comes from the caller
     * so the screen and the check agree on the date.
     */
    async addManual(dayTaskId: string, minutes: number, today: ISODate, note = ''): Promise<FocusSession> {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > MINUTES_PER_DAY) {
        throw new ValidationError('Enter 1 to 1440 minutes');
      }
      const cleanNote = checkNote(note);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.focusSessions, db.dayTasks), async () => {
        const task = await db.dayTasks.get(dayTaskId);
        if (!task) throw new ValidationError('Task not found');
        if (task.date > today) throw new ValidationError("You can't add time to a future day");
        if (!isTracked(task)) throw new ValidationError('Time is not tracked for this task');
        const [session] = await putTracked<FocusSession>(db, 'focusSession', [manualSession(task, minutes * 60, cleanNote)]);
        return session;
      });
    },

    /** FR-7.4: set or change a session's note. An empty note removes it. */
    async setNote(id: string, note: string): Promise<FocusSession> {
      const cleanNote = checkNote(note);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.focusSessions), async () => {
        const session = await db.focusSessions.get(id);
        if (!session) throw new ValidationError('This session no longer exists');
        const { note: _old, ...rest } = session;
        const [saved] = await putTracked<FocusSession>(db, 'focusSession', [cleanNote ? { ...rest, note: cleanNote } : rest]);
        return saved;
      });
    },

    /** FR-7.3: remove a wrong session, from the timer or added by hand. */
    remove(id: string) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.focusSessions), () => deleteTracked(db, 'focusSession', [id]));
    },

    listForLabel: (labelId: string, from: ISODate, to: ISODate) =>
      getDb().focusSessions.where('[labelId+date]').between([labelId, from], [labelId, to], true, true).toArray(),
  };

  // ---- Goals (FR-8) ----
  const goals = {
    list: () => getDb().goals.toArray(),

    get: (id: string) => getDb().goals.get(id),

    /** The target isn't set here: it comes from the checklist (FR-8.2). Without a name, an existing goal keeps its own. */
    async save(
      input: Pick<Goal, 'name' | 'labelId' | 'otherLabelIds' | 'startDate' | 'endDate'> & { id?: string },
    ): Promise<Goal> {
      const { labelId, startDate, endDate } = input;
      const name = input.name === undefined ? undefined : checkText(input.name, 'a name', MAX_GOAL_NAME);
      const otherLabelIds = goalLabelIds(input).slice(1);
      if (startDate > endDate) throw new ValidationError('Start date must be on or before end date');
      const db = getDb();
      return db.transaction('rw', tracked(db, db.goals), async () => {
        const previous: Partial<Goal> = (input.id !== undefined && (await db.goals.get(input.id))) || {};
        const { otherLabelIds: _old, ...kept } = previous;
        const next = {
          ...kept,
          id: input.id ?? newId(),
          ...(input.id === undefined && { tasksLinked: true }),
          ...(name !== undefined && { name }),
          labelId,
          ...(otherLabelIds.length > 0 && { otherLabelIds }),
          startDate,
          endDate,
        };
        const [goal] = await putTracked<Goal>(db, 'goal', [next]);
        return goal;
      });
    },

    /** FR-8.6: marks the goal complete as of today, or opens it again. */
    async setCompleted(id: string, completed: boolean): Promise<Goal> {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.goals), async () => {
        const goal = await db.goals.get(id);
        if (!goal) throw new ValidationError('This goal no longer exists');
        if ((goal.completedOn !== undefined) === completed) return goal;
        const { completedOn: _old, ...open } = goal;
        const next = completed ? { ...open, completedOn: toISODate(new Date()) } : open;
        const [saved] = await putTracked<Goal>(db, 'goal', [next]);
        return saved;
      });
    },

    /** Deletes the goal and its checklist (FR-8.4). Its tasks stay; their goalId then means nothing. */
    delete(id: string) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.goals, db.todoItems), async () => {
        const itemIds = (await db.todoItems.where('listId').equals(id).primaryKeys()) as string[];
        await deleteTracked(db, 'todoItem', itemIds);
        await deleteTracked(db, 'goal', [id]);
      });
    },

    /** The tasks that count towards the goal: untracked ones (FR-2.7) don't. */
    listDayTasks: async (goalId: string, from: ISODate, to: ISODate) =>
      (await days.listForGoal(goalId, from, to)).filter((t) => isTracked(t)),
  };

  // ---- Settings (synced) and active timer (device-local) ----
  const settings = {
    async getTimer(): Promise<TimerSettings> {
      const row = await getDb().settings.get(TIMER_SETTINGS_ID);
      if (!row) return DEFAULT_TIMER_SETTINGS;
      const { focusMin, shortBreakMin, longBreakMin, sessionsBeforeLongBreak } = row;
      return { focusMin, shortBreakMin, longBreakMin, sessionsBeforeLongBreak };
    },

    /** Section 7: each value must be within TIMER_SETTING_LIMITS. */
    async setTimer(timer: TimerSettings) {
      const L = TIMER_SETTING_LIMITS;
      const ok = (key: keyof TimerSettings) =>
        Number.isInteger(timer[key]) && timer[key] >= L[key].min && timer[key] <= L[key].max;
      if (!ok('focusMin')) throw new ValidationError(`Focus must be ${L.focusMin.min} to ${L.focusMin.max} minutes`);
      if (!ok('shortBreakMin') || !ok('longBreakMin'))
        throw new ValidationError(`Breaks must be ${L.shortBreakMin.min} to ${L.shortBreakMin.max} minutes`);
      if (!ok('sessionsBeforeLongBreak'))
        throw new ValidationError(
          `Sessions before a long break must be ${L.sessionsBeforeLongBreak.min} to ${L.sessionsBeforeLongBreak.max}`,
        );
      const db = getDb();
      await db.transaction('rw', tracked(db, db.settings), () =>
        putTracked<SettingsRecord>(db, 'settings', [{ id: TIMER_SETTINGS_ID, ...timer }]),
      );
    },
  };

  const activeTimer = {
    /** null when no timer is active (undefined is reserved for "still loading" in live queries). */
    async get(): Promise<ActiveTimer | null> {
      const row = await getDb().activeTimer.get(SINGLETON_KEY);
      if (!row) return null;
      const { key: _key, ...timer } = row;
      return timer;
    },

    /** Where the focus cycle stood when the timer was last saved, so a new timer can continue it. */
    async getCycle(): Promise<TimerCycle | null> {
      const row = await getDb().timerCycle.get(SINGLETON_KEY);
      if (!row) return null;
      const { key: _key, ...cycle } = row;
      return cycle;
    },

    /**
     * Saves the new timer state, any finished focus sessions and, if given, where the cycle
     * stands, in one transaction. Sessions take their date and label from the day task (FR-5.12:
     * credited to the task's day). Returns the saved state, which is null if the task has been
     * deleted in the meantime.
     */
    commit(timer: ActiveTimer | null, sessions: NewFocusSession[], cycle?: TimerCycle) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.activeTimer, db.timerCycle, db.focusSessions, db.dayTasks), async () => {
        if (cycle) await db.timerCycle.put({ ...cycle, key: SINGLETON_KEY });
        const toSave: Omit<Input<FocusSession>, never>[] = [];
        for (const s of sessions) {
          const task = await db.dayTasks.get(s.dayTaskId);
          if (task) toSave.push({ ...s, id: newId(), date: task.date, labelId: task.labelId });
        }
        await putTracked<FocusSession>(db, 'focusSession', toSave);
        if (timer && (await db.dayTasks.get(timer.dayTaskId))) {
          await db.activeTimer.put({ ...timer, key: SINGLETON_KEY });
          return timer;
        }
        await db.activeTimer.delete(SINGLETON_KEY);
        return null;
      });
    },
  };

  // ---- Todo lists (FR-12) and goal checklists (FR-8.4) ----
  function checkText(value: string, what: string, max: number): string {
    const clean = value.replace(/\s+/g, ' ').trim();
    if (!clean) throw new ValidationError(`Enter ${what}`);
    if (clean.length > max) throw new ValidationError(`Keep ${what} to ${max} characters`);
    return clean;
  }

  function checkDuration(durationMin: number | undefined): number {
    if (durationMin === undefined || !Number.isInteger(durationMin) || durationMin < 1) {
      throw new ValidationError('Enter the hours');
    }
    if (durationMin > MAX_ITEM_HOURS * 60) throw new ValidationError(`Keep the hours to ${MAX_ITEM_HOURS}`);
    return durationMin;
  }

  /**
   * Now, or just after the latest of `taken` if that is later, so two records made in the same
   * millisecond still keep the order they were made in.
   */
  const nextStamp = (taken: number[]) => Math.max(Date.now(), ...taken.map((t) => t + 1));
  /** Ties (possible between devices) fall back to the id, so the order is stable everywhere. */
  const byStamp = (stamp: number, id: string, otherStamp: number, otherId: string) =>
    stamp - otherStamp || id.localeCompare(otherId);

  async function getItem(db: TimeTrackerDB, id: string): Promise<TodoItem> {
    const item = await db.todoItems.get(id);
    if (!item) throw new ValidationError('This item no longer exists');
    return item;
  }

  /** Every edit of an item's content goes through here, so none can make it too large to sync. */
  async function putItem(db: TimeTrackerDB, item: Omit<TodoItem, 'updatedAt'> & { updatedAt?: number }): Promise<TodoItem> {
    // Measured as it will sync, with its updatedAt (which a new item gets on saving).
    if (new TextEncoder().encode(JSON.stringify({ updatedAt: Date.now(), ...item })).length > MAX_TODO_ITEM_BYTES) {
      throw new ValidationError('Too long to save');
    }
    const [saved] = await putTracked<TodoItem>(db, 'todoItem', [item]);
    return saved;
  }

  /**
   * After a change to a list's items: ticks each objective whose sub-objectives are all ticked and
   * unticks the rest (FR-8.4), then marks the list complete, or open again, by whether every item is
   * ticked (FR-12.7). Call inside a transaction over todoLists, goals and todoItems.
   */
  async function settle(db: TimeTrackerDB, listId: string): Promise<void> {
    const items = await db.todoItems.where('listId').equals(listId).toArray();
    const { subsOf } = groupItems(items);
    let doneAt = nextStamp(items.map((i) => i.doneAt ?? 0));
    const changed: TodoItem[] = [];
    for (const item of items) {
      const subs = subsOf.get(item.id);
      if (!subs) continue;
      const done = subs.every((i) => i.done);
      if (item.done !== done) changed.push({ ...item, done, doneAt: done ? doneAt++ : null });
    }
    if (changed.length > 0) await putTracked<TodoItem>(db, 'todoItem', changed);

    const complete = isChecklistDone(items);
    const today = toISODate(new Date());
    const list = await db.todoLists.get(listId);
    if (list) {
      const { completedOn, ...open } = list;
      if ((completedOn !== undefined) === complete) return;
      await putTracked<TodoList>(db, 'todoList', [complete ? { ...open, completedOn: today } : open]);
      return;
    }
    const goal = await db.goals.get(listId);
    if (!goal) return;
    const { checklistCompletedOn, ...open } = goal;
    if ((checklistCompletedOn !== undefined) === complete) return;
    await putTracked<Goal>(db, 'goal', [complete ? { ...open, checklistCompletedOn: today } : open]);
  }

  /** `listId` is a todo list's id or, for a goal's checklist, the goal's id. */
  const todos = {
    /** Oldest list first. */
    listLists: async () =>
      (await getDb().todoLists.toArray()).sort((a, b) => byStamp(a.createdAt, a.id, b.createdAt, b.id)),

    getList: (id: string) => getDb().todoLists.get(id),

    getItem: (id: string) => getDb().todoItems.get(id),

    /** Open items oldest first, then done items, most recently ticked first. */
    async listItems(listId: string): Promise<TodoItem[]> {
      const items = await getDb().todoItems.where('listId').equals(listId).toArray();
      const open = items.filter((i) => !i.done).sort((a, b) => byStamp(a.createdAt, a.id, b.createdAt, b.id));
      const done = items.filter((i) => i.done).sort((a, b) => byStamp(b.doneAt ?? 0, b.id, a.doneAt ?? 0, a.id));
      return [...open, ...done];
    },

    /**
     * Done and total item counts per list or goal id, leaving out sub-objectives (FR-8.4). Those with
     * no items are absent.
     */
    async counts(): Promise<Record<string, { done: number; total: number }>> {
      const byList = new Map<string, TodoItem[]>();
      await getDb().todoItems.each((i) => {
        const items = byList.get(i.listId);
        if (items) items.push(i);
        else byList.set(i.listId, [i]);
      });
      const counts: Record<string, { done: number; total: number }> = {};
      for (const [listId, items] of byList) {
        const { top } = groupItems(items);
        counts[listId] = { done: top.filter((i) => i.done).length, total: top.length };
      }
      return counts;
    },

    async createList(name: string): Promise<TodoList> {
      const clean = checkText(name, 'a list name', MAX_TODO_LIST_NAME);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists), async () => {
        const createdAt = nextStamp((await db.todoLists.toArray()).map((l) => l.createdAt));
        const [list] = await putTracked<TodoList>(db, 'todoList', [{ id: newId(), name: clean, createdAt }]);
        return list;
      });
    },

    async renameList(id: string, name: string): Promise<TodoList> {
      const clean = checkText(name, 'a list name', MAX_TODO_LIST_NAME);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists), async () => {
        const list = await db.todoLists.get(id);
        if (!list) throw new ValidationError('This list no longer exists');
        const [saved] = await putTracked<TodoList>(db, 'todoList', [{ ...list, name: clean }]);
        return saved;
      });
    },

    /** Deletes the list and every item in it. */
    deleteList(id: string) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists, db.todoItems), async () => {
        const itemIds = (await db.todoItems.where('listId').equals(id).primaryKeys()) as string[];
        await deleteTracked(db, 'todoItem', itemIds);
        await deleteTracked(db, 'todoList', [id]);
      });
    },

    /**
     * `description` is the editor's HTML (FR-12.6); null or '' adds the item without one.
     * `durationMin` is required for a goal's checklist (FR-8.2), and not kept for a todo list.
     * `parentId` makes it a sub-objective of that item (FR-8.4), which can't itself be one.
     */
    async addItem(
      listId: string,
      text: string,
      description: string | null = null,
      durationMin?: number,
      parentId?: string,
    ): Promise<TodoItem> {
      const clean = checkText(text, 'the item', MAX_TODO_TEXT);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists, db.goals, db.todoItems), async () => {
        const goal = await db.goals.get(listId);
        if (!goal && !(await db.todoLists.get(listId))) throw new ValidationError('This list no longer exists');
        const duration = goal ? { durationMin: checkDuration(durationMin) } : {};
        const siblings = await db.todoItems.where('listId').equals(listId).toArray();
        if (parentId !== undefined) {
          const parent = siblings.find((i) => i.id === parentId);
          if (!parent) throw new ValidationError('This item no longer exists');
          if (parent.parentId !== undefined) throw new ValidationError('A sub-item can’t have its own');
        }
        const createdAt = nextStamp(siblings.map((i) => i.createdAt));
        const item = {
          id: newId(),
          listId,
          ...(parentId !== undefined && { parentId }),
          text: clean,
          ...duration,
          done: false,
          createdAt,
          doneAt: null,
        };
        const saved = await putItem(db, description ? { ...item, description } : item);
        await settle(db, listId);
        return saved;
      });
    },

    async editItem(id: string, text: string): Promise<TodoItem> {
      const clean = checkText(text, 'the item', MAX_TODO_TEXT);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoItems), async () =>
        putItem(db, { ...(await getItem(db, id)), text: clean }),
      );
    },

    /** FR-8.2: how long an item of a goal's checklist should take. */
    async setDuration(id: string, durationMin: number): Promise<TodoItem> {
      checkDuration(durationMin);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoItems), async () => {
        const item = await getItem(db, id);
        return item.durationMin === durationMin ? item : putItem(db, { ...item, durationMin });
      });
    },

    /** FR-12.6: saves the description as the editor's HTML. null (or '') removes it. */
    async setDescription(id: string, html: string | null): Promise<TodoItem> {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoItems), async () => {
        const item = await getItem(db, id);
        if ((item.description ?? '') === (html ?? '')) return item;
        const { description: _old, ...rest } = item;
        return putItem(db, html ? { ...rest, description: html } : rest);
      });
    },

    /**
     * Ticks or unticks an item, and with an objective all its sub-objectives too (FR-8.4). An
     * objective is ticked once all its subs are, and the list is complete once every item is (FR-12.7).
     */
    async setDone(id: string, done: boolean): Promise<TodoItem> {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists, db.goals, db.todoItems), async () => {
        const item = await getItem(db, id);
        const siblings = await db.todoItems.where('listId').equals(item.listId).toArray();
        const subs = item.parentId === undefined ? siblings.filter((i) => i.parentId === id) : [];
        let doneAt = nextStamp(siblings.map((i) => i.doneAt ?? 0));
        const changed = [item, ...subs]
          .filter((i) => i.done !== done)
          .map((i) => ({ ...i, done, doneAt: done ? doneAt++ : null }));
        if (changed.length === 0) return item;
        await putTracked<TodoItem>(db, 'todoItem', changed);
        await settle(db, item.listId);
        return getItem(db, id);
      });
    },

    /** Deletes the items, with their sub-objectives (FR-8.4). */
    deleteItems(ids: string[]) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists, db.goals, db.todoItems), async () => {
        const doomed = (await db.todoItems.bulkGet(ids)).filter((i) => i !== undefined);
        const listIds = [...new Set(doomed.map((i) => i.listId))];
        const all = (await Promise.all(listIds.map((l) => db.todoItems.where('listId').equals(l).toArray()))).flat();
        const gone = new Set(ids);
        for (const i of all) if (i.parentId !== undefined && gone.has(i.parentId)) gone.add(i.id);
        await deleteTracked(db, 'todoItem', [...gone]);
        for (const listId of listIds) await settle(db, listId);
      });
    },
  };

  return { labels, days, focus, goals, settings, activeTimer, todos };
}

export type Repositories = ReturnType<typeof createRepositories>;

/** The app's repositories, bound to the signed-in account's database. */
export const repos = createRepositories(currentDb);
