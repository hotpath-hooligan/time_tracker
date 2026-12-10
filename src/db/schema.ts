import Dexie, { type EntityTable } from 'dexie';
import type {
  ActiveTimer,
  DayPlan,
  DayTask,
  FocusSession,
  Goal,
  Label,
  Routine,
  RoutineTask,
  TimerSettings,
} from '../domain/types';

// Singleton rows (settings, active timer) are stored under a fixed key.
export const SINGLETON_KEY = 'singleton';

export interface SettingsRow {
  key: typeof SINGLETON_KEY;
  timer: TimerSettings;
}

export interface ActiveTimerRow extends ActiveTimer {
  key: typeof SINGLETON_KEY;
}

export class TimeTrackerDB extends Dexie {
  labels!: EntityTable<Label, 'id'>;
  routines!: EntityTable<Routine, 'id'>;
  routineTasks!: EntityTable<RoutineTask, 'id'>;
  dayPlans!: EntityTable<DayPlan, 'date'>;
  dayTasks!: EntityTable<DayTask, 'id'>;
  focusSessions!: EntityTable<FocusSession, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  settings!: EntityTable<SettingsRow, 'key'>;
  activeTimer!: EntityTable<ActiveTimerRow, 'key'>;

  constructor(name = 'time-tracker') {
    super(name);
    // Only indexed fields are listed. Add new versions below; never edit a released one.
    this.version(1).stores({
      labels: 'id, name', // uniqueness is case-insensitive, enforced in repositories
      routines: 'id',
      routineTasks: 'id, routineId',
      dayPlans: 'date',
      dayTasks: 'id, date, [labelId+date]',
      focusSessions: 'id, dayTaskId, [labelId+date]',
      goals: 'id, labelId',
      settings: 'key',
      activeTimer: 'key',
    });
  }
}

export const db = new TimeTrackerDB();
