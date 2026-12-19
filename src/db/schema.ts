import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  ActiveTimer,
  DayTask,
  FocusSession,
  Goal,
  Label,
  PendingChange,
  RecordKind,
  SettingsRecord,
  SyncState,
  TimerCycle,
  TodoItem,
  TodoList,
  Tombstone,
} from '../domain/types';

// Device-local singleton rows (active timer, timer cycle, sync state) are stored under a fixed key.
export const SINGLETON_KEY = 'singleton';

export interface ActiveTimerRow extends ActiveTimer {
  key: typeof SINGLETON_KEY;
}

export interface TimerCycleRow extends TimerCycle {
  key: typeof SINGLETON_KEY;
}

export interface SyncStateRow extends SyncState {
  key: typeof SINGLETON_KEY;
}

/** Record kinds that are no longer stored or synced. */
const REMOVED_KINDS = ['routine', 'routineTask', 'dayPlan'];

/** HLD 6.3: one database per account. */
export const userDbName = (userId: string) => `time-tracker-${userId}`;

export class TimeTrackerDB extends Dexie {
  labels!: EntityTable<Label, 'id'>;
  dayTasks!: EntityTable<DayTask, 'id'>;
  focusSessions!: EntityTable<FocusSession, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  settings!: EntityTable<SettingsRecord, 'id'>;
  todoLists!: EntityTable<TodoList, 'id'>;
  todoItems!: EntityTable<TodoItem, 'id'>;
  activeTimer!: EntityTable<ActiveTimerRow, 'key'>;
  timerCycle!: EntityTable<TimerCycleRow, 'key'>;
  pendingChanges!: Table<PendingChange, [RecordKind, string]>;
  tombstones!: Table<Tombstone, [RecordKind, string]>;
  syncState!: EntityTable<SyncStateRow, 'key'>;

  constructor(name: string) {
    super(name);
    // Only indexed fields are listed. Add new versions below; never edit a released one.
    // (The pre-account "time-tracker" database used an older schema and is no longer opened.)
    this.version(1).stores({
      labels: 'id, name', // case-insensitive uniqueness is enforced in repositories
      routines: 'id',
      routineTasks: 'id, routineId',
      dayPlans: 'date',
      dayTasks: 'id, date, [labelId+date]',
      focusSessions: 'id, dayTaskId, [labelId+date]',
      goals: 'id, labelId',
      settings: 'id',
      activeTimer: 'key',
      pendingChanges: '[kind+id]',
      tombstones: '[kind+id]',
      syncState: 'key',
    });
    // Todo lists (FR-12). An app from before this version skipped todo records it pulled but
    // still moved past them, so pull everything again once; applying is idempotent (HLD 6.11).
    this.version(2)
      .stores({ todoLists: 'id', todoItems: 'id, listId' })
      .upgrade((tx) => tx.table('syncState').toCollection().modify({ lastRev: 0 }));
    // Where the focus cycle stands, kept when the timer stops (HLD 6.4). Device-local, not synced.
    this.version(3).stores({ timerCycle: 'key' });
    // Routines, and the day plans that recorded where one was applied, are gone. Drop their tables
    // and any changes to them not yet pushed: the server no longer accepts them.
    this.version(4)
      .stores({ routines: null, routineTasks: null, dayPlans: null })
      .upgrade(async (tx) => {
        const removed = (r: { kind: string }) => REMOVED_KINDS.includes(r.kind);
        await tx.table('pendingChanges').filter(removed).delete();
        await tx.table('tombstones').filter(removed).delete();
      });
    // A goal's tasks, found by the goal they're for (FR-8.3).
    this.version(5).stores({ dayTasks: 'id, date, [labelId+date], [goalId+date]' });
  }
}
