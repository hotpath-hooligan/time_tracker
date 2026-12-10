import { findOverlap, isValidRange, type TimeRange } from '../domain/time';
import {
  DEFAULT_ROUTINE_ID,
  DEFAULT_TIMER_SETTINGS,
  type ActiveTimer,
  type DayTask,
  type FocusSession,
  type Goal,
  type ISODate,
  type Label,
  type RoutineTask,
  type TimerSettings,
} from '../domain/types';
import { SINGLETON_KEY, db as defaultDb, type TimeTrackerDB } from './schema';

export class ValidationError extends Error {}

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

function assertRange(r: TimeRange) {
  if (!isValidRange(r)) throw new ValidationError('End time must be after start time on the same day');
}

export function createRepositories(db: TimeTrackerDB = defaultDb) {
  // ---- Labels (FR-2.4) ----
  const labels = {
    list: () => db.labels.orderBy('name').toArray(),

    async create(name: string, color: string): Promise<Label> {
      const trimmed = name.trim();
      if (!trimmed) throw new ValidationError('Label name is required');
      const clash = await db.labels.where('name').equalsIgnoreCase(trimmed).first();
      if (clash) throw new ValidationError(`Label "${clash.name}" already exists`);
      const label: Label = { id: newId(), name: trimmed, color };
      await db.labels.add(label);
      return label;
    },
  };

  // ---- Routine (FR-1) ----
  async function ensureRoutine() {
    const existing = await db.routines.get(DEFAULT_ROUTINE_ID);
    if (!existing) {
      await db.routines.put({ id: DEFAULT_ROUTINE_ID, name: 'My routine', updatedAt: nowIso() });
    }
  }

  const routine = {
    ensure: ensureRoutine,

    listTasks: () =>
      db.routineTasks.where('routineId').equals(DEFAULT_ROUTINE_ID).sortBy('startMin'),

    async saveTask(input: Omit<RoutineTask, 'id' | 'routineId'> & { id?: string }) {
      assertRange(input);
      return db.transaction('rw', db.routines, db.routineTasks, async () => {
        await ensureRoutine();
        const others = (await db.routineTasks.where('routineId').equals(DEFAULT_ROUTINE_ID).toArray())
          .filter((t) => t.id !== input.id);
        if (findOverlap(input, others)) throw new ValidationError('Overlaps another task in the routine');
        const task: RoutineTask = { ...input, id: input.id ?? newId(), routineId: DEFAULT_ROUTINE_ID };
        await db.routineTasks.put(task);
        await db.routines.update(DEFAULT_ROUTINE_ID, { updatedAt: nowIso() });
        return task;
      });
    },

    deleteTask: (id: string) => db.routineTasks.delete(id),
  };

  // ---- Day plans and day tasks (FR-3, FR-4) ----
  const days = {
    getPlan: (date: ISODate) => db.dayPlans.get(date),

    /** Dates from `dates` that already have a day plan (FR-3.3 warning). */
    async existingPlanDates(dates: ISODate[]): Promise<ISODate[]> {
      const plans = await db.dayPlans.bulkGet(dates);
      return plans.filter((p) => p !== undefined).map((p) => p.date);
    },

    listTasks: (date: ISODate) => db.dayTasks.where('date').equals(date).sortBy('startMin'),

    /** Focus minutes that applying/removing would delete, for the FR-3.3 warning. */
    async focusMinOnDates(dates: ISODate[]): Promise<number> {
      const tasks = await db.dayTasks.where('date').anyOf(dates).toArray();
      const sessions = await db.focusSessions.where('dayTaskId').anyOf(tasks.map((t) => t.id)).toArray();
      return sessions.reduce((sum, s) => sum + s.focusSec, 0) / 60;
    },

    /** FR-3.2/3.3: replaces each date's plan with a copy of the current routine. */
    async applyRoutine(dates: ISODate[]) {
      await db.transaction('rw', [db.routines, db.routineTasks, db.dayPlans, db.dayTasks, db.focusSessions], async () => {
        await ensureRoutine();
        const template = await db.routineTasks.where('routineId').equals(DEFAULT_ROUTINE_ID).toArray();
        await removePlans(dates);
        const appliedAt = nowIso();
        await db.dayPlans.bulkPut(
          dates.map((date) => ({ date, routineId: DEFAULT_ROUTINE_ID, appliedAt, edited: false })),
        );
        await db.dayTasks.bulkAdd(
          dates.flatMap((date) =>
            template.map<DayTask>((t) => ({
              id: newId(),
              date,
              labelId: t.labelId,
              startMin: t.startMin,
              endMin: t.endMin,
              sourceRoutineTaskId: t.id,
              updatedAt: appliedAt,
            })),
          ),
        );
      });
    },

    removePlans: (dates: ISODate[]) =>
      db.transaction('rw', [db.dayPlans, db.dayTasks, db.focusSessions], () => removePlans(dates)),

    /** FR-4.1, FR-4.3: add or edit a task on one day. Label changes move focus time with it. */
    async saveTask(input: Omit<DayTask, 'id' | 'updatedAt' | 'sourceRoutineTaskId'> & { id?: string }) {
      assertRange(input);
      return db.transaction('rw', [db.dayPlans, db.dayTasks, db.focusSessions], async () => {
        const others = (await db.dayTasks.where('date').equals(input.date).toArray()).filter((t) => t.id !== input.id);
        if (findOverlap(input, others)) throw new ValidationError('Overlaps another task on this day');
        const existing = input.id ? await db.dayTasks.get(input.id) : undefined;
        const task: DayTask = {
          ...input,
          id: input.id ?? newId(),
          sourceRoutineTaskId: existing?.sourceRoutineTaskId ?? null,
          updatedAt: nowIso(),
        };
        await db.dayTasks.put(task);
        if (existing && existing.labelId !== task.labelId) {
          await db.focusSessions.where('dayTaskId').equals(task.id).modify({ labelId: task.labelId });
        }
        await markEdited(input.date);
        return task;
      });
    },

    /** FR-4.2: deletes the task and its focus sessions. Caller confirms first. */
    deleteTask: (id: string) =>
      db.transaction('rw', [db.dayPlans, db.dayTasks, db.focusSessions], async () => {
        const task = await db.dayTasks.get(id);
        if (!task) return;
        await db.focusSessions.where('dayTaskId').equals(id).delete();
        await db.dayTasks.delete(id);
        await markEdited(task.date);
      }),
  };

  async function removePlans(dates: ISODate[]) {
    const taskIds = (await db.dayTasks.where('date').anyOf(dates).primaryKeys()) as string[];
    await db.focusSessions.where('dayTaskId').anyOf(taskIds).delete();
    await db.dayTasks.bulkDelete(taskIds);
    await db.dayPlans.bulkDelete(dates);
  }

  async function markEdited(date: ISODate) {
    const plan = await db.dayPlans.get(date);
    if (plan) await db.dayPlans.update(date, { edited: true });
    else await db.dayPlans.put({ date, routineId: DEFAULT_ROUTINE_ID, appliedAt: nowIso(), edited: true });
  }

  // ---- Focus sessions (FR-5, FR-7) ----
  const focus = {
    add: (s: Omit<FocusSession, 'id'>) => db.focusSessions.add({ ...s, id: newId() }),
    listForTask: (dayTaskId: string) => db.focusSessions.where('dayTaskId').equals(dayTaskId).toArray(),

    /** Focus seconds per day task on one date (FR-7.1). Tasks with no sessions are absent. */
    async totalsForDate(date: ISODate): Promise<Record<string, number>> {
      const taskIds = (await db.dayTasks.where('date').equals(date).primaryKeys()) as string[];
      const sessions = await db.focusSessions.where('dayTaskId').anyOf(taskIds).toArray();
      const totals: Record<string, number> = {};
      for (const s of sessions) totals[s.dayTaskId] = (totals[s.dayTaskId] ?? 0) + s.focusSec;
      return totals;
    },
    listForLabel: (labelId: string, from: ISODate, to: ISODate) =>
      db.focusSessions.where('[labelId+date]').between([labelId, from], [labelId, to], true, true).toArray(),
  };

  // ---- Goals (FR-8) ----
  const goals = {
    list: () => db.goals.toArray(),

    async save(input: Omit<Goal, 'id'> & { id?: string }) {
      if (!(input.targetMin > 0)) throw new ValidationError('Target must be more than 0');
      if (input.startDate > input.endDate) throw new ValidationError('Start date must be on or before end date');
      const clash = (await db.goals.where('labelId').equals(input.labelId).toArray()).find(
        (g) => g.id !== input.id && g.startDate <= input.endDate && input.startDate <= g.endDate,
      );
      if (clash) throw new ValidationError('This label already has a goal for overlapping dates');
      const goal: Goal = { ...input, id: input.id ?? newId() };
      await db.goals.put(goal);
      return goal;
    },

    delete: (id: string) => db.goals.delete(id),

    listDayTasksForLabel: (labelId: string, from: ISODate, to: ISODate) =>
      db.dayTasks.where('[labelId+date]').between([labelId, from], [labelId, to], true, true).toArray(),
  };

  // ---- Settings and active timer ----
  const settings = {
    async getTimer(): Promise<TimerSettings> {
      return (await db.settings.get(SINGLETON_KEY))?.timer ?? DEFAULT_TIMER_SETTINGS;
    },
    setTimer: (timer: TimerSettings) => db.settings.put({ key: SINGLETON_KEY, timer }),
  };

  const activeTimer = {
    async get(): Promise<ActiveTimer | undefined> {
      const row = await db.activeTimer.get(SINGLETON_KEY);
      if (!row) return undefined;
      const { key: _key, ...timer } = row;
      return timer;
    },
    set: (timer: ActiveTimer) => db.activeTimer.put({ ...timer, key: SINGLETON_KEY }),
    clear: () => db.activeTimer.delete(SINGLETON_KEY),
  };

  return { labels, routine, days, focus, goals, settings, activeTimer };
}

export type Repositories = ReturnType<typeof createRepositories>;
export const repos = createRepositories();
