import { format, parseISO } from 'date-fns';
import { dayTaskIdFor, labelIdFor, MAX_LABEL_LENGTH } from '../domain/ids';
import type { NewFocusSession } from '../domain/timer';
import { shiftDate } from '../domain/focusHistory';
import { findOverlap, formatHHmm, isValidRange, MINUTES_PER_DAY, splitAtMidnight, type TimeRange } from '../domain/time';
import {
  DEFAULT_ROUTINE_ID,
  DEFAULT_TIMER_SETTINGS,
  isTaskTracked,
  isTracked,
  MAX_NOTE_LENGTH,
  MAX_TODO_ITEM_BYTES,
  MAX_TODO_LIST_NAME,
  MAX_TODO_TEXT,
  TIMER_SETTINGS_ID,
  type ActiveTimer,
  type DayPlan,
  type DayTask,
  type FocusSession,
  type Goal,
  type ISODate,
  type Label,
  type RoutineTask,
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

    async create(name: string, color: string, track = true): Promise<Label> {
      const db = getDb();
      const trimmed = name.trim();
      if (!trimmed) throw new ValidationError('Label name is required');
      if (trimmed.length > MAX_LABEL_LENGTH) throw new ValidationError(`Label name must be ${MAX_LABEL_LENGTH} characters or fewer`);
      const id = labelIdFor(trimmed);
      return db.transaction('rw', tracked(db, db.labels), async () => {
        const clash = await db.labels.get(id);
        if (clash) throw new ValidationError(`Label "${clash.name}" already exists`);
        const [label] = await putTracked<Label>(db, 'label', [{ id, name: trimmed, color, tracked: track }]);
        return label;
      });
    },

    /** FR-2.6. A label with goals stays tracked: its goals would silently stop counting. */
    async setTracked(id: string, track: boolean): Promise<void> {
      const db = getDb();
      await db.transaction('rw', tracked(db, db.labels, db.goals), async () => {
        const label = await db.labels.get(id);
        if (!label) throw new ValidationError('Label not found');
        if (!track && (await db.goals.where('labelId').equals(id).count()) > 0) {
          throw new ValidationError(`"${label.name}" has goals. Delete them before turning off time tracking.`);
        }
        await putTracked<Label>(db, 'label', [{ ...label, tracked: track }]);
      });
    },
  };

  // ---- Routine (FR-1) ----
  /**
   * The routine row is a fixed container. It's written locally with updatedAt 0 and not
   * tracked, so every device has it without creating a change to sync.
   */
  async function ensureRoutine(db: TimeTrackerDB) {
    if (!(await db.routines.get(DEFAULT_ROUTINE_ID))) {
      await db.routines.put({ id: DEFAULT_ROUTINE_ID, name: 'My routine', updatedAt: 0 });
    }
  }

  const routine = {
    ensure: () => ensureRoutine(getDb()),

    listTasks: () => getDb().routineTasks.where('routineId').equals(DEFAULT_ROUTINE_ID).sortBy('startMin'),

    async saveTask(input: Omit<Input<RoutineTask>, 'id' | 'routineId'> & { id?: string }) {
      if (input.endMin < input.startMin) {
        throw new ValidationError("Routine tasks can't cross midnight. Make two: one ending at 23:59, one starting at 00:00.");
      }
      assertRange(input);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.routines, db.routineTasks), async () => {
        await ensureRoutine(db);
        const others = (await db.routineTasks.where('routineId').equals(DEFAULT_ROUTINE_ID).toArray()).filter(
          (t) => t.id !== input.id,
        );
        if (findOverlap(input, others)) throw new ValidationError('Overlaps another task in the routine');
        const [task] = await putTracked<RoutineTask>(db, 'routineTask', [
          { ...input, id: input.id ?? newId(), routineId: DEFAULT_ROUTINE_ID },
        ]);
        return task;
      });
    },

    deleteTask(id: string) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.routineTasks), () => deleteTracked(db, 'routineTask', [id]));
    },
  };

  // ---- Day plans and day tasks (FR-3, FR-4) ----
  const dayTables = (db: TimeTrackerDB) => tracked(db, db.dayPlans, db.dayTasks, db.focusSessions, db.activeTimer);

  const days = {
    getPlan: (date: ISODate) => getDb().dayPlans.get(date),

    /** Dates from `dates` that already have a day plan (FR-3.3 warning). */
    async existingPlanDates(dates: ISODate[]): Promise<ISODate[]> {
      const plans = await getDb().dayPlans.bulkGet(dates);
      return plans.filter((p) => p !== undefined).map((p) => p.date);
    },

    listTasks: (date: ISODate) => getDb().dayTasks.where('date').equals(date).sortBy('startMin'),

    getTask: (id: string) => getDb().dayTasks.get(id),

    /** All day tasks from `from` to `to`, inclusive. */
    listTasksBetween: (from: ISODate, to: ISODate) =>
      getDb().dayTasks.where('date').between(from, to, true, true).toArray(),

    /** Focus minutes that applying/removing would delete, for the FR-3.3 warning. */
    async focusMinOnDates(dates: ISODate[]): Promise<number> {
      const db = getDb();
      const tasks = await db.dayTasks.where('date').anyOf(dates).toArray();
      const sessions = await db.focusSessions.where('dayTaskId').anyOf(tasks.map((t) => t.id)).toArray();
      return sessions.reduce((sum, s) => sum + s.focusSec, 0) / 60;
    },

    /**
     * FR-3.2/3.3: replaces each date's plan with a copy of the current routine. Day task ids are
     * derived from the date and routine task, so two devices applying the same routine to the
     * same day produce the same records (FR-11.6).
     */
    async applyRoutine(dates: ISODate[]) {
      const db = getDb();
      await db.transaction('rw', tracked(db, db.routines, db.routineTasks, db.dayPlans, db.dayTasks, db.focusSessions, db.activeTimer), async () => {
        await ensureRoutine(db);
        const template = await db.routineTasks.where('routineId').equals(DEFAULT_ROUTINE_ID).toArray();
        await removePlans(db, dates);
        const appliedAt = Date.now();
        await putTracked<DayPlan>(
          db,
          'dayPlan',
          dates.map((date) => ({ date, routineId: DEFAULT_ROUTINE_ID, appliedAt, edited: false })),
        );
        await putTracked<DayTask>(
          db,
          'dayTask',
          dates.flatMap((date) =>
            template.map((t) => ({
              id: dayTaskIdFor(date, t.id),
              date,
              labelId: t.labelId,
              startMin: t.startMin,
              endMin: t.endMin,
              sourceRoutineTaskId: t.id,
              ...(t.tracked !== undefined && { tracked: t.tracked }),
            })),
          ),
        );
      });
    },

    removePlans(dates: ISODate[]) {
      const db = getDb();
      return db.transaction('rw', dayTables(db), () => removePlans(db, dates));
    },

    /**
     * FR-4.1, FR-4.3: add or edit a task on one day. Label changes move focus time with it.
     * FR-4.4: a task that runs past midnight is saved as two tasks, this day's part and the next
     * day's, in one transaction: if either part overlaps another task, neither is saved.
     * Returns this day's task.
     */
    async saveTask(input: Omit<Input<DayTask>, 'id' | 'sourceRoutineTaskId'> & { id?: string }) {
      const split = splitAtMidnight(input);
      const thisDay = split ? { ...input, ...split.thisDay } : input;
      assertRange(thisDay);
      const db = getDb();
      return db.transaction('rw', [...dayTables(db), db.labels], async () => {
        const task = await putDayTask(db, thisDay, (clash) => `Overlaps ${clash} on this day`);
        if (split?.nextDay) {
          const nextDate = shiftDate(input.date, 1);
          const nextPart = { date: nextDate, labelId: input.labelId, tracked: input.tracked, ...split.nextDay };
          await putDayTask(
            db,
            nextPart,
            (clash) => `The part after midnight overlaps ${clash} on ${formatDateShort(nextDate)}`,
          );
        }
        return task;
      });
    },

    /** FR-4.2: deletes the task and its focus sessions. Caller confirms first. */
    deleteTask(id: string) {
      const db = getDb();
      return db.transaction('rw', dayTables(db), async () => {
        const task = await db.dayTasks.get(id);
        if (!task) return;
        const sessionIds = (await db.focusSessions.where('dayTaskId').equals(id).primaryKeys()) as string[];
        await deleteTracked(db, 'focusSession', sessionIds);
        await deleteTracked(db, 'dayTask', [id]);
        await clearTimerFor(db, [id]);
        await markEdited(db, task.date);
      });
    },
  };

  async function putDayTask(
    db: TimeTrackerDB,
    input: Omit<Input<DayTask>, 'id' | 'sourceRoutineTaskId'> & { id?: string },
    /** Gets the clashing task as "LLD 00:00–02:00", so the user knows what to move. */
    overlapMessage: (clash: string) => string,
  ) {
    const others = (await db.dayTasks.where('date').equals(input.date).toArray()).filter((t) => t.id !== input.id);
    const clash = findOverlap(input, others);
    if (clash) {
      const name = (await db.labels.get(clash.labelId))?.name ?? 'a task';
      throw new ValidationError(overlapMessage(`${name} ${formatHHmm(clash.startMin)}–${formatHHmm(clash.endMin)}`));
    }
    const existing = input.id ? await db.dayTasks.get(input.id) : undefined;
    if (existing && existing.tracked !== false && input.tracked === false) await assertCanUntrack(db, existing.id);
    const [task] = await putTracked<DayTask>(db, 'dayTask', [
      { ...input, id: input.id ?? newId(), sourceRoutineTaskId: existing?.sourceRoutineTaskId ?? null },
    ]);
    if (existing && existing.labelId !== task.labelId) {
      const sessions = await db.focusSessions.where('dayTaskId').equals(task.id).toArray();
      await putTracked<FocusSession>(db, 'focusSession', sessions.map((s) => ({ ...s, labelId: task.labelId })));
    }
    await markEdited(db, input.date);
    return task;
  }

  /** FR-2.7: focus on an untracked task would count nowhere, so it can't have any. */
  async function assertCanUntrack(db: TimeTrackerDB, dayTaskId: string) {
    if ((await db.activeTimer.get(SINGLETON_KEY))?.dayTaskId === dayTaskId) {
      throw new ValidationError('Stop the timer on this task before turning off tracking');
    }
    if ((await db.focusSessions.where('dayTaskId').equals(dayTaskId).count()) > 0) {
      throw new ValidationError('This task has focus time recorded. Remove it in the time log before turning off tracking');
    }
  }

  async function removePlans(db: TimeTrackerDB, dates: ISODate[]) {
    const taskIds = (await db.dayTasks.where('date').anyOf(dates).primaryKeys()) as string[];
    const sessionIds = (await db.focusSessions.where('dayTaskId').anyOf(taskIds).primaryKeys()) as string[];
    await deleteTracked(db, 'focusSession', sessionIds);
    await deleteTracked(db, 'dayTask', taskIds);
    await deleteTracked(db, 'dayPlan', dates);
    await clearTimerFor(db, taskIds);
  }

  /** A running timer on a deleted task would ring for nothing, so remove it too. */
  async function clearTimerFor(db: TimeTrackerDB, taskIds: string[]) {
    const timer = await db.activeTimer.get(SINGLETON_KEY);
    if (timer && taskIds.includes(timer.dayTaskId)) await db.activeTimer.delete(SINGLETON_KEY);
  }

  async function markEdited(db: TimeTrackerDB, date: ISODate) {
    const plan = await db.dayPlans.get(date);
    if (plan?.edited) return;
    await putTracked<DayPlan>(db, 'dayPlan', [
      plan ? { ...plan, edited: true } : { date, routineId: DEFAULT_ROUTINE_ID, appliedAt: Date.now(), edited: true },
    ]);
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
      return db.focusSessions.where('dayTaskId').anyOf(taskIds).toArray();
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
      return db.transaction('rw', tracked(db, db.focusSessions, db.dayTasks, db.labels), async () => {
        const task = await db.dayTasks.get(dayTaskId);
        if (!task) throw new ValidationError('Task not found');
        if (task.date > today) throw new ValidationError("You can't add time to a future day");
        if (!isTaskTracked(task, await db.labels.get(task.labelId))) throw new ValidationError('Time is not tracked for this task');
        const now = Date.now();
        const [session] = await putTracked<FocusSession>(db, 'focusSession', [
          {
            id: newId(),
            dayTaskId,
            date: task.date,
            labelId: task.labelId,
            startedAt: now,
            endedAt: now,
            focusSec: minutes * 60,
            manual: true,
            ...(cleanNote && { note: cleanNote }),
          },
        ]);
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

    async save(input: Omit<Input<Goal>, 'id'> & { id?: string }) {
      if (!(input.targetMin > 0)) throw new ValidationError('Target must be more than 0');
      if (input.startDate > input.endDate) throw new ValidationError('Start date must be on or before end date');
      const db = getDb();
      return db.transaction('rw', tracked(db, db.goals, db.labels), async () => {
        if (!isTracked(await db.labels.get(input.labelId))) {
          throw new ValidationError('Goals need a label whose time is tracked');
        }
        const clash = (await db.goals.where('labelId').equals(input.labelId).toArray()).find(
          (g) => g.id !== input.id && g.startDate <= input.endDate && input.startDate <= g.endDate,
        );
        if (clash) throw new ValidationError('This label already has a goal for overlapping dates');
        const [goal] = await putTracked<Goal>(db, 'goal', [{ ...input, id: input.id ?? newId() }]);
        return goal;
      });
    },

    /** Deletes the goal and its checklist (FR-8.4). */
    delete(id: string) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.goals, db.todoItems), async () => {
        const itemIds = (await db.todoItems.where('listId').equals(id).primaryKeys()) as string[];
        await deleteTracked(db, 'todoItem', itemIds);
        await deleteTracked(db, 'goal', [id]);
      });
    },

    /** Tasks turned off one by one (FR-2.7) don't count towards the goal. */
    listDayTasksForLabel: async (labelId: string, from: ISODate, to: ISODate) =>
      (await getDb().dayTasks.where('[labelId+date]').between([labelId, from], [labelId, to], true, true).toArray()).filter(
        (t) => t.tracked !== false,
      ),
  };

  // ---- Settings (synced) and active timer (device-local) ----
  const settings = {
    async getTimer(): Promise<TimerSettings> {
      const row = await getDb().settings.get(TIMER_SETTINGS_ID);
      if (!row) return DEFAULT_TIMER_SETTINGS;
      const { focusMin, shortBreakMin, longBreakMin, sessionsBeforeLongBreak } = row;
      return { focusMin, shortBreakMin, longBreakMin, sessionsBeforeLongBreak };
    },

    /** Section 7: focus 1-120 min, breaks 1-60 min, long-break interval 1-10. */
    async setTimer(timer: TimerSettings) {
      const ok = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
      if (!ok(timer.focusMin, 1, 120)) throw new ValidationError('Focus must be 1 to 120 minutes');
      if (!ok(timer.shortBreakMin, 1, 60) || !ok(timer.longBreakMin, 1, 60))
        throw new ValidationError('Breaks must be 1 to 60 minutes');
      if (!ok(timer.sessionsBeforeLongBreak, 1, 10))
        throw new ValidationError('Sessions before a long break must be 1 to 10');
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
  async function putItem(db: TimeTrackerDB, item: TodoItem): Promise<TodoItem> {
    if (new TextEncoder().encode(JSON.stringify(item)).length > MAX_TODO_ITEM_BYTES) {
      throw new ValidationError('This description is too long to save. Shorten it, or split it across items.');
    }
    const [saved] = await putTracked<TodoItem>(db, 'todoItem', [item]);
    return saved;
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

    /** Done and total item counts per list or goal id. Those with no items are absent. */
    async counts(): Promise<Record<string, { done: number; total: number }>> {
      const counts: Record<string, { done: number; total: number }> = {};
      await getDb().todoItems.each((i) => {
        const c = (counts[i.listId] ??= { done: 0, total: 0 });
        c.total++;
        if (i.done) c.done++;
      });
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

    async addItem(listId: string, text: string): Promise<TodoItem> {
      const clean = checkText(text, 'the item', MAX_TODO_TEXT);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists, db.goals, db.todoItems), async () => {
        if (!(await db.todoLists.get(listId)) && !(await db.goals.get(listId))) {
          throw new ValidationError('This list no longer exists');
        }
        const siblings = await db.todoItems.where('listId').equals(listId).toArray();
        const createdAt = nextStamp(siblings.map((i) => i.createdAt));
        const [item] = await putTracked<TodoItem>(db, 'todoItem', [
          { id: newId(), listId, text: clean, done: false, createdAt, doneAt: null },
        ]);
        return item;
      });
    },

    async editItem(id: string, text: string): Promise<TodoItem> {
      const clean = checkText(text, 'the item', MAX_TODO_TEXT);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoItems), async () =>
        putItem(db, { ...(await getItem(db, id)), text: clean }),
      );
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

    async setDone(id: string, done: boolean): Promise<TodoItem> {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoItems), async () => {
        const item = await getItem(db, id);
        if (item.done === done) return item;
        const siblings = done ? await db.todoItems.where('listId').equals(item.listId).toArray() : [];
        const doneAt = done ? nextStamp(siblings.map((i) => i.doneAt ?? 0)) : null;
        const [saved] = await putTracked<TodoItem>(db, 'todoItem', [{ ...item, done, doneAt }]);
        return saved;
      });
    },

    deleteItems(ids: string[]) {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoItems), () => deleteTracked(db, 'todoItem', ids));
    },
  };

  return { labels, routine, days, focus, goals, settings, activeTimer, todos };
}

export type Repositories = ReturnType<typeof createRepositories>;

/** The app's repositories, bound to the signed-in account's database. */
export const repos = createRepositories(currentDb);
