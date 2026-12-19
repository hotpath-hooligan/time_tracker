import { format, parseISO } from 'date-fns';
import { labelIdFor, MAX_LABEL_LENGTH } from '../domain/ids';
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
import {
  DEFAULT_TIMER_SETTINGS,
  donePct,
  isTracked,
  MAX_ITEM_HOURS,
  MAX_NOTE_LENGTH,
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

/** Past this many tasks, reading every session once is quicker than looking up each task's. */
const MANY_TASKS = 1000;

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
        const clash = await db.labels.get(id);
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

    /**
     * FR-4.1, FR-4.3: add or edit a task on one day. Label changes move focus time with it.
     * FR-4.4: a task that runs past midnight is saved as two tasks, this day's part and the next
     * day's, in one transaction: if either part overlaps another task, neither is saved.
     * Returns this day's task.
     */
    async saveTask(input: Omit<Input<DayTask>, 'id'> & { id?: string }) {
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

    /**
     * FR-2.8: how much of an untracked task was done, 0 to 100. Does nothing if it was deleted or
     * is tracked by now.
     */
    async setDonePct(id: string, pct: number): Promise<void> {
      if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new ValidationError('Must be 0 to 100%');
      const db = getDb();
      return db.transaction('rw', tracked(db, db.dayTasks), async () => {
        const task = await db.dayTasks.get(id);
        if (!task || isTracked(task) || donePct(task) === pct) return;
        const { done: _done, donePct: _pct, ...rest } = task;
        await putTracked<DayTask>(db, 'dayTask', [{ ...rest, ...doneFields(pct) }]);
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

  /** FR-2.8 as stored: nothing at 0%, and no percentage at 100%. */
  const doneFields = (pct: number): Pick<DayTask, 'done' | 'donePct'> =>
    pct === 0 ? {} : pct === 100 ? { done: true } : { done: true, donePct: pct };

  function hasEnded({ date, endMin }: Pick<DayTask, 'date' | 'endMin'>): boolean {
    const now = new Date();
    const today = toISODate(now);
    return date < today || (date === today && endMin <= now.getHours() * 60 + now.getMinutes());
  }

  async function putDayTask(
    db: TimeTrackerDB,
    input: Omit<Input<DayTask>, 'id'> & { id?: string },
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
    if (existing && isTracked(existing) && !isTracked(input)) await assertCanUntrack(db, existing.id);
    // FR-2.8: an edit keeps how much was done. Untracked time added once it is over (FR-13.4) is already done.
    const pct = isTracked(input) ? 0 : existing ? donePct(existing) : hasEnded(input) ? 100 : 0;
    const { done: _done, donePct: _pct, ...rest } = input;
    const [task] = await putTracked<DayTask>(db, 'dayTask', [{ ...rest, id: input.id ?? newId(), ...doneFields(pct) }]);
    if (existing && existing.labelId !== task.labelId) {
      const sessions = await db.focusSessions.where('dayTaskId').equals(task.id).toArray();
      await putTracked<FocusSession>(db, 'focusSession', sessions.map((s) => ({ ...s, labelId: task.labelId })));
    }
    return task;
  }

  /** FR-2.6: focus on an untracked task would count nowhere, so it can't have any. */
  async function assertCanUntrack(db: TimeTrackerDB, dayTaskId: string) {
    if ((await db.activeTimer.get(SINGLETON_KEY))?.dayTaskId === dayTaskId) {
      throw new ValidationError('Stop the timer on this task before turning off tracking');
    }
    if ((await db.focusSessions.where('dayTaskId').equals(dayTaskId).count()) > 0) {
      throw new ValidationError('This task has focus time recorded. Remove it in the time log before turning off tracking');
    }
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
  /** FR-8.3. A completed goal doesn't count, so the label can have its next one right away (FR-8.6). */
  async function assertNoGoalOverlap(db: TimeTrackerDB, goal: Omit<Goal, 'updatedAt'>) {
    if (goal.completedOn !== undefined) return;
    const clash = (await db.goals.where('labelId').equals(goal.labelId).toArray()).find(
      (g) =>
        g.id !== goal.id && g.completedOn === undefined && g.startDate <= goal.endDate && goal.startDate <= g.endDate,
    );
    if (clash) throw new ValidationError('This label already has a goal for overlapping dates');
  }

  const goals = {
    list: () => getDb().goals.toArray(),

    get: (id: string) => getDb().goals.get(id),

    /** The target isn't set here: it comes from the checklist (FR-8.2). */
    async save(input: Pick<Goal, 'labelId' | 'startDate' | 'endDate'> & { id?: string }): Promise<Goal> {
      const { labelId, startDate, endDate } = input;
      if (startDate > endDate) throw new ValidationError('Start date must be on or before end date');
      const db = getDb();
      return db.transaction('rw', tracked(db, db.goals), async () => {
        const previous = input.id === undefined ? undefined : await db.goals.get(input.id);
        const next = { ...previous, id: input.id ?? newId(), labelId, startDate, endDate };
        await assertNoGoalOverlap(db, next);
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
        await assertNoGoalOverlap(db, next);
        const [saved] = await putTracked<Goal>(db, 'goal', [next]);
        return saved;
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

    /** Untracked tasks (FR-2.6) don't count towards the goal. */
    listDayTasksForLabel: async (labelId: string, from: ISODate, to: ISODate) =>
      (await getDb().dayTasks.where('[labelId+date]').between([labelId, from], [labelId, to], true, true).toArray()).filter(
        (t) => isTracked(t),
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

    /**
     * FR-12.7: marks a todo list, or a goal's checklist, complete as of today, or opens it again.
     * Its items stay as they are.
     */
    async setCompleted(listId: string, completed: boolean): Promise<void> {
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists, db.goals), async () => {
        const today = toISODate(new Date());
        const list = await db.todoLists.get(listId);
        if (list) {
          const { completedOn, ...open } = list;
          if ((completedOn !== undefined) === completed) return;
          await putTracked<TodoList>(db, 'todoList', [completed ? { ...open, completedOn: today } : open]);
          return;
        }
        const goal = await db.goals.get(listId);
        if (!goal) throw new ValidationError('This list no longer exists');
        const { checklistCompletedOn, ...open } = goal;
        if ((checklistCompletedOn !== undefined) === completed) return;
        await putTracked<Goal>(db, 'goal', [completed ? { ...open, checklistCompletedOn: today } : open]);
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
     */
    async addItem(
      listId: string,
      text: string,
      description: string | null = null,
      durationMin?: number,
    ): Promise<TodoItem> {
      const clean = checkText(text, 'the item', MAX_TODO_TEXT);
      const db = getDb();
      return db.transaction('rw', tracked(db, db.todoLists, db.goals, db.todoItems), async () => {
        const goal = await db.goals.get(listId);
        if (!goal && !(await db.todoLists.get(listId))) throw new ValidationError('This list no longer exists');
        const duration = goal ? { durationMin: checkDuration(durationMin) } : {};
        const siblings = await db.todoItems.where('listId').equals(listId).toArray();
        const createdAt = nextStamp(siblings.map((i) => i.createdAt));
        const item = { id: newId(), listId, text: clean, ...duration, done: false, createdAt, doneAt: null };
        return putItem(db, description ? { ...item, description } : item);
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

  return { labels, days, focus, goals, settings, activeTimer, todos };
}

export type Repositories = ReturnType<typeof createRepositories>;

/** The app's repositories, bound to the signed-in account's database. */
export const repos = createRepositories(currentDb);
