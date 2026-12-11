import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { startFocus } from '../domain/timer';
import { DEFAULT_TIMER_SETTINGS } from '../domain/types';
import { createRepositories, ValidationError } from './repositories';
import { TimeTrackerDB } from './schema';

let db: TimeTrackerDB;
let repos: ReturnType<typeof createRepositories>;

beforeEach(() => {
  db = new TimeTrackerDB(`test-${crypto.randomUUID()}`);
  repos = createRepositories(db);
});

describe('repositories', () => {
  it('rejects label names that differ only by case (FR-2.4)', async () => {
    await repos.labels.create('learn_french', '#4f46e5');
    await expect(repos.labels.create('Learn_French', '#000000')).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects overlapping routine tasks (FR-2.3)', async () => {
    const label = await repos.labels.create('study', '#000000');
    await repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600 });
    await expect(repos.routine.saveTask({ labelId: label.id, startMin: 570, endMin: 630 })).rejects.toThrow(
      'Overlaps',
    );
  });

  it('applies the routine as copies and replacing it deletes focus time (FR-1.3, FR-3.3)', async () => {
    const label = await repos.labels.create('study', '#000000');
    const rt = await repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600 });
    await repos.days.applyRoutine(['2026-12-10']);

    const [dayTask] = await repos.days.listTasks('2026-12-10');
    expect(dayTask.sourceRoutineTaskId).toBe(rt.id);

    // Editing the routine does not change the applied day.
    await repos.routine.saveTask({ ...rt, endMin: 660 });
    expect((await repos.days.listTasks('2026-12-10'))[0].endMin).toBe(600);

    await repos.focus.add({
      dayTaskId: dayTask.id,
      date: dayTask.date,
      labelId: label.id,
      startedAt: 0,
      endedAt: 1_500_000,
      focusSec: 1500,
    });
    expect(await repos.days.focusMinOnDates(['2026-12-10'])).toBe(25);

    await repos.days.applyRoutine(['2026-12-10']);
    expect(await db.focusSessions.count()).toBe(0);
    expect((await repos.days.listTasks('2026-12-10'))[0].endMin).toBe(660);
  });

  it('moves focus time to the new label when a day task is relabelled (FR-4.3)', async () => {
    const a = await repos.labels.create('a', '#000000');
    const b = await repos.labels.create('b', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: a.id, startMin: 0, endMin: 60 });
    await repos.focus.add({ dayTaskId: task.id, date: task.date, labelId: a.id, startedAt: 0, endedAt: 1, focusSec: 60 });

    await repos.days.saveTask({ ...task, labelId: b.id });
    expect(await repos.focus.listForLabel(b.id, '2026-12-01', '2026-12-31')).toHaveLength(1);
    expect((await repos.days.getPlan('2026-12-10'))?.edited).toBe(true);
  });

  it('commits timer state and credits sessions to the task day and label (FR-5.12)', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 1380, endMin: 1440 });
    const timer = startFocus(task.id, DEFAULT_TIMER_SETTINGS, Date.UTC(2026, 11, 10, 18, 20));

    expect(await repos.activeTimer.commit(timer, [])).toEqual(timer);
    expect(await repos.activeTimer.get()).toEqual(timer);

    // A session that ran past midnight is still dated on the task's day.
    await repos.activeTimer.commit(null, [{ dayTaskId: task.id, startedAt: 1, endedAt: 2, focusSec: 1500 }]);
    const sessions = await repos.focus.listForTask(task.id);
    expect(sessions).toMatchObject([{ date: '2026-12-10', labelId: label.id, focusSec: 1500 }]);
    expect(await repos.activeTimer.get()).toBeNull();
  });

  it('clears the active timer when its task is deleted', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 0, endMin: 60 });
    await repos.activeTimer.commit(startFocus(task.id, DEFAULT_TIMER_SETTINGS, 0), []);
    await repos.days.deleteTask(task.id);
    expect(await repos.activeTimer.get()).toBeNull();
    // Committing a timer for a deleted task stores nothing.
    expect(await repos.activeTimer.commit(startFocus(task.id, DEFAULT_TIMER_SETTINGS, 0), [])).toBeNull();
  });

  it('validates timer settings (section 7)', async () => {
    await expect(repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 0 })).rejects.toThrow('Focus');
    await expect(repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, longBreakMin: 61 })).rejects.toThrow('Breaks');
    await repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 50 });
    expect((await repos.settings.getTimer()).focusMin).toBe(50);
  });

  it('rejects overlapping goals for the same label (FR-8.3)', async () => {
    const label = await repos.labels.create('fr', '#000000');
    await repos.goals.save({ labelId: label.id, targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-10' });
    await expect(
      repos.goals.save({ labelId: label.id, targetMin: 60, startDate: '2026-12-10', endDate: '2026-12-20' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      repos.goals.save({ labelId: label.id, targetMin: 60, startDate: '2026-12-11', endDate: '2026-12-20' }),
    ).resolves.toBeDefined();
  });
});

describe('change tracking for sync (HLD 6.11)', () => {
  const pending = async () =>
    (await db.pendingChanges.toArray()).map((p) => `${p.kind}:${p.id}${p.deleted ? ' (deleted)' : ''}`).sort();

  it('records a pending change in the same transaction as each write', async () => {
    const label = await repos.labels.create('Learn_French', '#000000');
    expect(label.id).toBe('lbl:learn_french');
    const rt = await repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600 });
    await repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 50 });

    expect(await pending()).toEqual(['label:lbl:learn_french', `routineTask:${rt.id}`, 'settings:timer']);
    // The fixed routine container is created locally and not synced.
    expect(await db.routines.get('default')).toMatchObject({ updatedAt: 0 });
  });

  it('gives routine-derived day tasks deterministic ids (FR-11.6)', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const rt = await repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600 });
    await repos.days.applyRoutine(['2026-12-10']);
    expect((await repos.days.listTasks('2026-12-10')).map((t) => t.id)).toEqual([`2026-12-10:${rt.id}`]);
  });

  it('leaves tombstones and pending deletes for deleted records, including cascades', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 0, endMin: 60 });
    const session = await repos.focus.add({
      dayTaskId: task.id,
      date: task.date,
      labelId: label.id,
      startedAt: 0,
      endedAt: 1,
      focusSec: 60,
    });
    await db.pendingChanges.clear(); // as if already synced

    await repos.days.deleteTask(task.id);
    // The day plan was already marked edited when the task was added, so it isn't written again.
    expect(await pending()).toEqual([`dayTask:${task.id} (deleted)`, `focusSession:${session.id} (deleted)`]);
    expect(await db.tombstones.count()).toBe(2);
  });

  it('orders successive edits even within one millisecond', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const a = await repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600 });
    const b = await repos.routine.saveTask({ ...a, endMin: 610 });
    const c = await repos.routine.saveTask({ ...b, endMin: 620 });
    expect(b.updatedAt).toBeGreaterThan(a.updatedAt);
    expect(c.updatedAt).toBeGreaterThan(b.updatedAt);
    expect((await db.pendingChanges.get(['routineTask', a.id]))?.updatedAt).toBe(c.updatedAt);
  });

  it('clears the tombstone when a deleted record is written again', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const rt = await repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600 });
    await repos.routine.deleteTask(rt.id);
    expect(await db.tombstones.get(['routineTask', rt.id])).toBeDefined();
    const again = await repos.routine.saveTask({ ...rt });
    expect(await db.tombstones.get(['routineTask', rt.id])).toBeUndefined();
    expect(again.updatedAt).toBeGreaterThan(rt.updatedAt);
  });
});
