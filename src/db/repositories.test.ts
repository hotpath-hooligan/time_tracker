import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startFocus } from '../domain/timer';
import { SLEEP } from '../domain/systemLabels';
import { DEFAULT_TIMER_SETTINGS, donePct, isTimed, isTracked, MAX_DESCRIPTION_LENGTH, type DayTask } from '../domain/types';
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

  it('rejects overlapping tasks on one day (FR-2.3)', async () => {
    const label = await repos.labels.create('study', '#000000');
    await repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 540, endMin: 600 });
    await expect(
      repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 570, endMin: 630 }),
    ).rejects.toThrow('Overlaps study 09:00–10:00 on this day');
  });

  it('moves focus time to the new label when a day task is relabelled (FR-4.3)', async () => {
    const a = await repos.labels.create('a', '#000000');
    const b = await repos.labels.create('b', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: a.id, startMin: 0, endMin: 60 });
    await repos.focus.add({ dayTaskId: task.id, date: task.date, labelId: a.id, startedAt: 0, endedAt: 1, focusSec: 60 });

    await repos.days.saveTask({ ...task, labelId: b.id });
    expect(await repos.focus.listForLabel(b.id, '2026-12-01', '2026-12-31')).toHaveLength(1);
  });

  it('saves a task that runs past midnight as two tasks, or neither (FR-4.4)', async () => {
    const label = await repos.labels.create('maths', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-31', labelId: label.id, startMin: 1380, endMin: 120 });

    expect(task).toMatchObject({ date: '2026-12-31', startMin: 1380, endMin: 1440 });
    expect(await repos.days.listTasks('2027-01-01')).toMatchObject([{ labelId: label.id, startMin: 0, endMin: 120 }]);

    // The next day's 01:00 is taken, so the whole save fails and nothing new is written.
    await repos.days.saveTask({ date: '2027-01-02', labelId: label.id, startMin: 30, endMin: 90 });
    await expect(
      repos.days.saveTask({ date: '2027-01-01', labelId: label.id, startMin: 1320, endMin: 60 }),
    ).rejects.toThrow('The part after midnight overlaps maths 00:30–01:30 on Sat 2 Jan');
    expect(await repos.days.listTasks('2027-01-01')).toHaveLength(1);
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

  it('lets any number of goals share a label and dates (FR-8.2)', async () => {
    const [fr, books] = await Promise.all(['fr', 'books'].map((n) => repos.labels.create(n, '#000000')));
    const dates = { startDate: '2026-12-01', endDate: '2026-12-10' };
    await repos.goals.save({ name: 'A', labelId: fr.id, otherLabelIds: [books.id], ...dates });
    await repos.goals.save({ name: 'B', labelId: fr.id, otherLabelIds: [books.id], ...dates });
    expect(await repos.goals.list()).toHaveLength(2);
  });

  it('counts a task towards the goal it names, whatever the labels (FR-8.3)', async () => {
    const [fr, books] = await Promise.all(['fr', 'books'].map((n) => repos.labels.create(n, '#000000')));
    const dates = { startDate: '2026-12-01', endDate: '2026-12-10' };
    const a = await repos.goals.save({ name: 'A', labelId: fr.id, ...dates });
    const b = await repos.goals.save({ name: 'B', labelId: fr.id, ...dates });
    const save = (startMin: number, rest: { labelId: string; goalId?: string; id?: string }) =>
      repos.days.saveTask({ date: '2026-12-10', startMin, endMin: startMin + 60, ...rest });
    const forA = await save(0, { labelId: fr.id, goalId: a.id });
    const otherLabel = await save(60, { labelId: books.id, goalId: a.id });
    const none = await save(120, { labelId: fr.id });
    // A set: tasks of one day come in no set order.
    const tasksOf = async (id: string) =>
      new Set((await repos.goals.listDayTasks(id, '2026-12-01', '2026-12-10')).map((t) => t.id));
    expect(await tasksOf(a.id)).toEqual(new Set([forA.id, otherLabel.id]));
    expect(await tasksOf(b.id)).toEqual(new Set());
    expect(none).not.toHaveProperty('goalId');

    await save(0, { id: forA.id, labelId: fr.id, goalId: b.id });
    expect(await tasksOf(a.id)).toEqual(new Set([otherLabel.id]));
    expect(await tasksOf(b.id)).toEqual(new Set([forA.id]));
    await save(0, { id: forA.id, labelId: fr.id });
    expect(await tasksOf(b.id)).toEqual(new Set());
  });

  it("keeps a task's own name, but not one that is its label's (FR-2.1)", async () => {
    const fr = await repos.labels.create('French', '#000000');
    const slot = { date: '2026-12-10', labelId: fr.id, startMin: 0, endMin: 60 };
    const task = await repos.days.saveTask({ ...slot, name: '  Chapter   3 ' });
    expect(task.name).toBe('Chapter 3');
    await expect(repos.days.saveTask({ ...slot, startMin: 30 })).rejects.toThrow('Overlaps Chapter 3 00:00–01:00');
    for (const name of ['', '  ', 'french']) {
      expect(await repos.days.saveTask({ ...slot, id: task.id, name })).not.toHaveProperty('name');
    }
    await expect(repos.days.saveTask({ ...slot, id: task.id, name: 'x'.repeat(61) })).rejects.toThrow('60 characters');
  });

  it('puts the name and goal on both parts of a task that runs past midnight (FR-4.4)', async () => {
    const fr = await repos.labels.create('fr', '#000000');
    await repos.days.saveTask({ date: '2026-12-10', name: 'Essay', labelId: fr.id, goalId: 'g', startMin: 1380, endMin: 60 });
    const parts = [...(await repos.days.listTasks('2026-12-10')), ...(await repos.days.listTasks('2026-12-11'))];
    expect(parts).toMatchObject([
      { name: 'Essay', goalId: 'g', endMin: 1440 },
      { name: 'Essay', goalId: 'g', endMin: 60 },
    ]);
  });

  it('lists the latest tasks first (FR-4.5)', async () => {
    const fr = await repos.labels.create('fr', '#000000');
    for (const [date, startMin] of [['2026-12-10', 600], ['2026-12-11', 0], ['2026-12-10', 0], ['2026-12-11', 600]] as const) {
      await repos.days.saveTask({ date, labelId: fr.id, startMin, endMin: startMin + 60 });
    }
    expect((await repos.days.listLatest()).map((t) => `${t.date} ${t.startMin}`)).toEqual([
      '2026-12-11 600',
      '2026-12-11 0',
      '2026-12-10 600',
      '2026-12-10 0',
    ]);
  });

  it('gives a goal a name and several labels (FR-8.2)', async () => {
    const [fr, books, films] = await Promise.all(['fr', 'books', 'films'].map((n) => repos.labels.create(n, '#000000')));
    const dates = { startDate: '2026-12-01', endDate: '2026-12-10' };
    const goal = await repos.goals.save({
      name: '  Pass   B1 ',
      labelId: fr.id,
      otherLabelIds: [books.id, fr.id, books.id],
      ...dates,
    });
    expect(goal).toMatchObject({ name: 'Pass B1', labelId: fr.id, otherLabelIds: [books.id] });
    await expect(repos.goals.save({ name: ' ', labelId: films.id, ...dates })).rejects.toThrow('Enter a name');
    await expect(repos.goals.save({ name: 'x'.repeat(61), labelId: films.id, ...dates })).rejects.toThrow('60 characters');

    // Back to one label. Saving without a name keeps it.
    const edited = await repos.goals.save({ id: goal.id, labelId: books.id, ...dates });
    expect(edited).toMatchObject({ name: 'Pass B1', labelId: books.id });
    expect(edited).not.toHaveProperty('otherLabelIds');
  });
});

describe('change tracking for sync (HLD 6.11)', () => {
  const pending = async () =>
    (await db.pendingChanges.toArray()).map((p) => `${p.kind}:${p.id}${p.deleted ? ' (deleted)' : ''}`).sort();

  it('records a pending change in the same transaction as each write', async () => {
    const label = await repos.labels.create('Learn_French', '#000000');
    expect(label.id).toBe('lbl:learn_french');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 540, endMin: 600 });
    await repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 50 });

    expect(await pending()).toEqual([`dayTask:${task.id}`, 'label:lbl:learn_french', 'settings:timer']);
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
    expect(await pending()).toEqual([`dayTask:${task.id} (deleted)`, `focusSession:${session.id} (deleted)`]);
    expect(await db.tombstones.count()).toBe(2);
  });

  it('orders successive edits even within one millisecond', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const a = await repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 540, endMin: 600 });
    const b = await repos.days.saveTask({ ...a, endMin: 610 });
    const c = await repos.days.saveTask({ ...b, endMin: 620 });
    expect(b.updatedAt).toBeGreaterThan(a.updatedAt);
    expect(c.updatedAt).toBeGreaterThan(b.updatedAt);
    expect((await db.pendingChanges.get(['dayTask', a.id]))?.updatedAt).toBe(c.updatedAt);
  });

  it('clears the tombstone when a deleted record is written again', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: label.id, startMin: 540, endMin: 600 });
    await repos.days.deleteTask(task.id);
    expect(await db.tombstones.get(['dayTask', task.id])).toBeDefined();
    const again = await repos.days.saveTask({ ...task });
    expect(await db.tombstones.get(['dayTask', task.id])).toBeUndefined();
    expect(again.updatedAt).toBeGreaterThan(task.updatedAt);
  });
});

// Far enough away to stay in the past and the future.
const PAST = '2020-01-01';
const FUTURE = '2999-01-01';
const hour = { startMin: 780, endMin: 840 };
const doneSec = async (task: { id: string; date: string }) => (await repos.focus.totalsForDate(task.date))[task.id] ?? 0;

describe('everyday labels (FR-2.6)', () => {
  it('take no focus, and are stored once a task has one', async () => {
    expect(await repos.labels.list()).toEqual([]);
    const task = await repos.days.saveTask({ date: PAST, labelId: SLEEP.id, goalId: 'g', ...hour });
    expect(await repos.labels.list()).toMatchObject([SLEEP]);
    expect(await db.pendingChanges.get(['label', SLEEP.id])).toBeDefined();
    expect(isTracked(task)).toBe(false);
    await expect(repos.focus.addManual(task.id, 10, '2026-12-13')).rejects.toThrow('not tracked');
    await repos.days.setDonePct(task.id, 50);
    expect(await repos.days.getTask(task.id)).toEqual(task);
    expect(task).not.toHaveProperty('goalId');
  });

  it("can't be created again, and keep a color they already had", async () => {
    await expect(repos.labels.create('sleep', '#000000')).rejects.toThrow('already exists');
    await db.labels.put({ id: 'lbl:workout', name: 'workout', color: '#123456', updatedAt: 1 });
    await repos.days.saveTask({ date: PAST, labelId: 'lbl:workout', ...hour });
    expect(await db.labels.get('lbl:workout')).toMatchObject({ name: 'workout', color: '#123456' });
  });

  it('are kept on both parts of a task that runs past midnight', async () => {
    await repos.days.saveTask({ date: PAST, labelId: SLEEP.id, startMin: 1380, endMin: 60 });
    expect(await repos.days.listTasks('2020-01-02')).toMatchObject([{ labelId: SLEEP.id, startMin: 0, endMin: 60 }]);
  });

  it('can replace a label that was only ticked, but not one with other focus', async () => {
    const label = await repos.labels.create('lld', '#000000');
    const task = await repos.days.saveTask({ date: PAST, labelId: label.id, ...hour });
    await repos.days.setDonePct(task.id, 100);
    await repos.days.saveTask({ ...task, labelId: SLEEP.id });
    expect(await doneSec(task)).toBe(0);

    // Back again: it was done, so it still is.
    await repos.days.saveTask({ ...task, labelId: label.id });
    expect(await doneSec(task)).toBe(3600);
    await repos.focus.addManual(task.id, 10, '2026-12-13', 'chapter 2');
    await expect(repos.days.saveTask({ ...task, labelId: SLEEP.id })).rejects.toThrow('focus time recorded');
    expect(await doneSec(task)).toBe(4200); // nothing was dropped on the way
  });
});

describe('setting how much was done (FR-2.8)', () => {
  async function newTask(date = PAST) {
    await repos.labels.create('study', '#000000').catch(() => {});
    return repos.days.saveTask({ date, labelId: 'lbl:study', ...hour });
  }
  const timed = (task: DayTask, focusSec: number) =>
    repos.focus.add({ dayTaskId: task.id, date: task.date, labelId: task.labelId, startedAt: 0, endedAt: 1, focusSec });

  it('is focus added by hand, in one session however often it changes', async () => {
    const task = await newTask();
    expect(await doneSec(task)).toBe(0); // planned isn't done, even once its time is over
    for (const pct of [100, 40, 65]) {
      await repos.days.setDonePct(task.id, pct);
      expect(await doneSec(task)).toBe(36 * pct);
    }
    expect(await repos.focus.listForTask(task.id)).toMatchObject([{ manual: true, labelId: 'lbl:study', date: PAST }]);
    expect(await repos.days.getTask(task.id)).toEqual(task);
    await repos.days.setDonePct(task.id, 0);
    expect(await repos.focus.listForTask(task.id)).toEqual([]);
  });

  it('adds to what the timer recorded, and never takes from it', async () => {
    const task = await newTask();
    await timed(task, 1500);
    await repos.days.setDonePct(task.id, 100);
    expect(await doneSec(task)).toBe(3600);
    for (const pct of [10, 0]) {
      await repos.days.setDonePct(task.id, pct);
      expect(await doneSec(task)).toBe(1500);
    }
  });

  it('keeps time added by hand with a note', async () => {
    const task = await newTask();
    await repos.focus.addManual(task.id, 20, '2026-12-13', 'chapter 2');
    await repos.focus.addManual(task.id, 10, '2026-12-13');
    await repos.days.setDonePct(task.id, 50);
    expect(await doneSec(task)).toBe(1800);
    await repos.days.setDonePct(task.id, 0);
    expect(await repos.focus.listForTask(task.id)).toMatchObject([{ note: 'chapter 2', focusSec: 1200 }]);
  });

  it('rejects other values, and ignores a task that was deleted', async () => {
    const task = await newTask();
    for (const bad of [-5, 101, 2.5, NaN]) await expect(repos.days.setDonePct(task.id, bad)).rejects.toThrow('0 to 100');
    await expect(repos.days.setDonePct('gone', 100)).resolves.toBeUndefined();
  });
});

describe('filling in unknown time (FR-13.4)', () => {
  const fill = (date: string, labelId: string, slot = hour) => repos.days.saveTask({ date, labelId, ...slot }, { filled: true });

  it('counts as done, with any label', async () => {
    const study = await repos.labels.create('study', '#000000');
    expect(await doneSec(await fill(PAST, study.id))).toBe(3600);
    expect(await repos.focus.listForTask((await fill('2020-01-03', SLEEP.id)).id)).toEqual([]);
  });

  it('counts both parts past midnight, and nothing still to come', async () => {
    const study = await repos.labels.create('study', '#000000');
    await fill(PAST, study.id, { startMin: 1380, endMin: 60 });
    const [next] = await repos.days.listTasks('2020-01-02');
    expect(await doneSec(next)).toBe(3600);
    expect(await doneSec(await fill(FUTURE, study.id))).toBe(0);
  });
});

describe('Track time (FR-2.7)', () => {
  const newTask = async (noTimer: boolean, slot = hour) => {
    const { id } = await repos.labels.create('study', '#000000');
    return repos.days.saveTask({ date: PAST, labelId: id, noTimer, ...slot });
  };

  it('is on unless turned off, on both parts of a task that runs past midnight', async () => {
    const on = await newTask(false);
    expect(isTimed(on)).toBe(true);
    expect(on).not.toHaveProperty('noTimer');
    const off = await repos.days.saveTask({ ...on, noTimer: true, startMin: 1380, endMin: 60 });
    const [next] = await repos.days.listTasks('2020-01-02');
    for (const part of [off, next]) expect([isTimed(part), isTracked(part)]).toEqual([false, true]);
  });

  it('off, what was done is still focus, so it counts towards goals', async () => {
    const task = await newTask(true);
    await repos.days.saveTask({ ...task, goalId: 'g' });
    expect(await repos.days.setDonePct(task.id, 40)).toBe(40);
    expect(await doneSec(task)).toBe(1440);
    expect(await repos.goals.listDayTasks('g', PAST, PAST)).toHaveLength(1);
  });

  it('keeps what was done when it is turned off or on, and timer time is the least it can be', async () => {
    const task = await newTask(false);
    await repos.focus.add({ dayTaskId: task.id, date: PAST, labelId: task.labelId, startedAt: 0, endedAt: 1, focusSec: 1800 });
    await repos.days.saveTask({ ...task, noTimer: true });
    expect(await repos.days.setDonePct(task.id, 20)).toBe(50);
    expect(await repos.days.setDonePct(task.id, 75)).toBe(75);
    await repos.days.saveTask({ ...task, noTimer: false });
    expect(await doneSec(task)).toBe(2700);
  });

  it("can't be turned off while the timer is on the task", async () => {
    const task = await newTask(false);
    await repos.activeTimer.commit(startFocus(task.id, DEFAULT_TIMER_SETTINGS, 0), []);
    await expect(repos.days.saveTask({ ...task, noTimer: true })).rejects.toThrow('Stop the timer first');
    expect(isTimed((await repos.days.getTask(task.id))!)).toBe(true);
  });

  it("isn't kept with an everyday label", async () => {
    const task = await repos.days.saveTask({ date: PAST, labelId: SLEEP.id, noTimer: true, ...hour });
    expect(task).not.toHaveProperty('noTimer');
  });
});

describe('tasks from when each had its own tracking setting (FR-2.7)', () => {
  const old = (over: Partial<DayTask> = {}): DayTask => ({ id: 'old', date: PAST, labelId: 'lbl:lunch', ...hour, tracked: false, updatedAt: 1, ...over });

  it('keep their tick and percentage, through an edit too', async () => {
    await db.dayTasks.put(old());
    await repos.days.setDonePct('old', 60);
    const { id, date, labelId } = old();
    const edited = await repos.days.saveTask({ id, date, labelId, noTimer: true, startMin: 780, endMin: 850 });
    expect(edited).toMatchObject({ tracked: false, done: true, donePct: 60, endMin: 850 });
    expect(await repos.focus.listForTask('old')).toEqual([]);

    await repos.days.setDonePct('old', 100);
    expect(donePct((await repos.days.getTask('old'))!)).toBe(100);
    await repos.days.setDonePct('old', 0);
    expect(await repos.days.getTask('old')).not.toHaveProperty('done');
  });

  it('are like any other once Track time is turned on: what was done of them stays done', async () => {
    await db.dayTasks.put(old({ done: true, donePct: 50 }));
    const task = await repos.days.saveTask({ id: 'old', date: PAST, labelId: 'lbl:lunch', noTimer: false, ...hour });
    expect(isTimed(task)).toBe(true);
    expect(await doneSec(task)).toBe(1800);
  });

  it('follow a new label: what was done of them stays done', async () => {
    const study = await repos.labels.create('study', '#000000');
    await db.dayTasks.put(old({ done: true, donePct: 50 }));
    const task = await repos.days.saveTask({ id: 'old', date: PAST, labelId: study.id, ...hour });
    expect(isTracked(task)).toBe(true);
    expect(task).not.toHaveProperty('done');
    expect(await doneSec(task)).toBe(1800);
  });
});

describe('adjusting time by hand (FR-7.3)', () => {
  const today = '2026-12-11';

  async function taskOn(date: string) {
    const label = await repos.labels.create('study', '#000000');
    return repos.days.saveTask({ date, labelId: label.id, startMin: 540, endMin: 600 });
  }

  it('adds time to a past day, credited to that day and label', async () => {
    const task = await taskOn('2026-12-09');
    const s = await repos.focus.addManual(task.id, 45, today);
    expect(s).toMatchObject({ dayTaskId: task.id, date: '2026-12-09', labelId: task.labelId, focusSec: 2700, manual: true });
    expect(await repos.focus.totalsForDate('2026-12-09')).toEqual({ [task.id]: 2700 });
    expect(await db.pendingChanges.get(['focusSession', s.id])).toBeDefined();
  });

  it('allows today but not a future day', async () => {
    await expect(repos.focus.addManual((await taskOn(today)).id, 10, today)).resolves.toBeDefined();
    const future = await repos.days.saveTask({ date: '2026-12-12', labelId: 'lbl:study', startMin: 540, endMin: 600 });
    await expect(repos.focus.addManual(future.id, 10, today)).rejects.toThrow('future');
  });

  it('rejects bad minute values', async () => {
    const task = await taskOn('2026-12-10');
    for (const bad of [0, -5, 1.5, 1441]) {
      await expect(repos.focus.addManual(task.id, bad, today)).rejects.toThrow('1 to 1440');
    }
  });

  it('adds, changes, and clears a session note, and the change syncs (FR-7.4)', async () => {
    const task = await taskOn('2026-12-09');
    const s = await repos.focus.addManual(task.id, 30, today, '  read   chapter 2 ');
    expect(s.note).toBe('read chapter 2');
    await db.pendingChanges.clear();

    const edited = await repos.focus.setNote(s.id, 'finished chapter 3');
    expect(edited).toMatchObject({ id: s.id, focusSec: 1800, note: 'finished chapter 3' });
    expect(edited.updatedAt).toBeGreaterThan(s.updatedAt);
    expect(await db.pendingChanges.get(['focusSession', s.id])).toBeDefined();

    const cleared = await repos.focus.setNote(s.id, '   ');
    expect(cleared).not.toHaveProperty('note');
    expect(await db.focusSessions.get(s.id)).not.toHaveProperty('note');
  });

  it('leaves the note out when none is given, and rejects one that is too long', async () => {
    const task = await taskOn('2026-12-09');
    expect(await repos.focus.addManual(task.id, 30, today)).not.toHaveProperty('note');
    await expect(repos.focus.addManual(task.id, 30, today, 'x'.repeat(201))).rejects.toThrow('200 characters');
    await expect(repos.focus.setNote('missing', 'hi')).rejects.toThrow('no longer exists');
  });

  it('finds the first day with anything on it', async () => {
    expect(await repos.days.firstDate()).toBeUndefined();
    const { labelId } = await taskOn('2026-12-09');
    await repos.days.saveTask({ date: '2026-11-30', labelId, startMin: 540, endMin: 600 });
    expect(await repos.days.firstDate()).toBe('2026-11-30');
  });

  it('removes a session and leaves a tombstone so the delete syncs', async () => {
    const task = await taskOn('2026-12-09');
    const s = await repos.focus.addManual(task.id, 30, today);
    await repos.focus.remove(s.id);
    expect(await repos.focus.totalsForDate('2026-12-09')).toEqual({});
    expect(await db.tombstones.get(['focusSession', s.id])).toBeDefined();
  });
});

describe('focus.listBetween', () => {
  it('returns every session dated within the range, across labels', async () => {
    const a = await repos.labels.create('a', '#000000');
    const b = await repos.labels.create('b', '#000000');
    const ta = await repos.days.saveTask({ date: '2026-12-09', labelId: a.id, startMin: 0, endMin: 60 });
    const tb = await repos.days.saveTask({ date: '2026-12-10', labelId: b.id, startMin: 0, endMin: 60 });
    const out = await repos.days.saveTask({ date: '2026-12-12', labelId: a.id, startMin: 0, endMin: 60 });
    for (const t of [ta, tb, out]) await repos.focus.addManual(t.id, 10, '2026-12-31');

    const sessions = await repos.focus.listBetween('2026-12-09', '2026-12-11');
    expect(sessions.map((s) => s.dayTaskId).sort()).toEqual([ta.id, tb.id].sort());
  });

  it('returns the same for a range with a great many tasks', async () => {
    const task = (id: string, date: string) => ({ id, date, labelId: 'a', startMin: 0, endMin: 60, updatedAt: 1 });
    const session = (id: string, dayTaskId: string, date: string) => ({
      id, dayTaskId, date, labelId: 'a', startedAt: 1, endedAt: 2, focusSec: 60, updatedAt: 1,
    });
    await db.dayTasks.bulkAdd([
      ...Array.from({ length: 1001 }, (_, i) => task(`in-${i}`, '2026-12-09')),
      task('out', '2026-12-12'),
    ]);
    await db.focusSessions.bulkAdd([
      session('first', 'in-0', '2026-12-09'),
      session('last', 'in-1000', '2026-12-09'),
      session('outside', 'out', '2026-12-12'),
    ]);

    const sessions = await repos.focus.listBetween('2026-12-09', '2026-12-11');
    expect(sessions.map((s) => s.id).sort()).toEqual(['first', 'last']);
  });
});

describe('todo lists (FR-12)', () => {
  it('creates, renames and lists lists in the order they were made', async () => {
    const a = await repos.todos.createList('  Groceries ');
    const b = await repos.todos.createList('Trip');
    expect(a.name).toBe('Groceries');
    await repos.todos.renameList(a.id, 'Shopping');
    expect((await repos.todos.listLists()).map((l) => l.name)).toEqual(['Shopping', 'Trip']);
    expect(await db.pendingChanges.get(['todoList', b.id])).toBeDefined();
  });

  it('rejects empty and over-long names and items', async () => {
    await expect(repos.todos.createList('   ')).rejects.toThrow('Enter a list name');
    await expect(repos.todos.createList('x'.repeat(61))).rejects.toThrow('60 characters');
    const list = await repos.todos.createList('Groceries');
    await expect(repos.todos.addItem(list.id, '')).rejects.toThrow('Enter the item');
    await expect(repos.todos.addItem(list.id, 'x'.repeat(301))).rejects.toThrow('300 characters');
    await expect(repos.todos.addItem('missing', 'milk')).rejects.toThrow('no longer exists');
  });

  it('ticks items, keeps open ones first and the latest ticked first among done', async () => {
    const list = await repos.todos.createList('Groceries');
    const milk = await repos.todos.addItem(list.id, 'milk');
    const eggs = await repos.todos.addItem(list.id, 'eggs');
    const bread = await repos.todos.addItem(list.id, 'bread');
    await repos.todos.setDone(milk.id, true);
    await repos.todos.setDone(bread.id, true);
    expect((await repos.todos.listItems(list.id)).map((i) => i.text)).toEqual(['eggs', 'bread', 'milk']);
    expect(await repos.todos.counts()).toEqual({ [list.id]: { done: 2, total: 3 } });

    const reopened = await repos.todos.setDone(milk.id, false);
    expect(reopened).toMatchObject({ done: false, doneAt: null });
    await repos.todos.editItem(eggs.id, 'a dozen eggs');
    expect((await repos.todos.listItems(list.id)).map((i) => i.text)).toEqual(['milk', 'a dozen eggs', 'bread']);
  });

  it('keeps the order things were made in, even within one millisecond', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      const a = await repos.todos.createList('A');
      const b = await repos.todos.createList('B');
      expect(b.createdAt).toBeGreaterThan(a.createdAt);
      const texts = ['one', 'two', 'three', 'four', 'five'];
      for (const t of texts) await repos.todos.addItem(a.id, t);
      expect((await repos.todos.listItems(a.id)).map((i) => i.text)).toEqual(texts);
      const items = await repos.todos.listItems(a.id);
      for (const i of items.slice(0, 3)) await repos.todos.setDone(i.id, true);
      expect((await repos.todos.listItems(a.id)).map((i) => i.text)).toEqual(['four', 'five', 'three', 'two', 'one']);
    } finally {
      now.mockRestore();
    }
  });

  it('deletes items, and deleting a list deletes its items with tombstones that sync', async () => {
    const list = await repos.todos.createList('Groceries');
    const other = await repos.todos.createList('Trip');
    const milk = await repos.todos.addItem(list.id, 'milk');
    const eggs = await repos.todos.addItem(list.id, 'eggs');
    const passport = await repos.todos.addItem(other.id, 'passport');

    await repos.todos.deleteItems([milk.id]);
    expect((await repos.todos.listItems(list.id)).map((i) => i.text)).toEqual(['eggs']);
    expect(await db.tombstones.get(['todoItem', milk.id])).toBeDefined();

    await repos.todos.deleteList(list.id);
    expect(await repos.todos.getList(list.id)).toBeUndefined();
    expect(await db.todoItems.get(eggs.id)).toBeUndefined();
    expect(await db.pendingChanges.get(['todoItem', eggs.id])).toMatchObject({ deleted: true });
    expect(await db.pendingChanges.get(['todoList', list.id])).toMatchObject({ deleted: true });
    expect(await db.todoItems.get(passport.id)).toBeDefined();
  });

  it('saves, changes and removes a description, and keeps it through other edits (FR-12.6)', async () => {
    const list = await repos.todos.createList('Study');
    const item = await repos.todos.addItem(list.id, 'graphs');
    expect(item).not.toHaveProperty('description');

    await repos.todos.setDescription(item.id, '<p>BFS <strong>then</strong> DFS</p>');
    await repos.todos.setDone(item.id, true);
    await repos.todos.editItem(item.id, 'graph search');
    expect(await repos.todos.getItem(item.id)).toMatchObject({
      text: 'graph search',
      done: true,
      description: '<p>BFS <strong>then</strong> DFS</p>',
    });

    await repos.todos.setDescription(item.id, null);
    expect(await repos.todos.getItem(item.id)).not.toHaveProperty('description');
    await expect(repos.todos.setDescription('missing', '<p>x</p>')).rejects.toThrow('no longer exists');
  });

  it('adds an item with its description, or without one when it is empty (FR-12.6)', async () => {
    const list = await repos.todos.createList('Study');
    const graphs = await repos.todos.addItem(list.id, 'graphs', '<p>BFS <em>first</em></p>');
    expect(await repos.todos.getItem(graphs.id)).toMatchObject({ text: 'graphs', description: '<p>BFS <em>first</em></p>' });
    expect(await repos.todos.addItem(list.id, 'trees', '')).not.toHaveProperty('description');
    await expect(repos.todos.addItem(list.id, 'huge', `<p>${'अ'.repeat(25_000)}</p>`)).rejects.toThrow('Too long to save');
    expect(await repos.todos.listItems(list.id)).toHaveLength(2);
  });

  it('does not record a change when the description is the same', async () => {
    const list = await repos.todos.createList('Study');
    const item = await repos.todos.addItem(list.id, 'graphs');
    const saved = await repos.todos.setDescription(item.id, '<p>a</p>');
    expect((await repos.todos.setDescription(item.id, '<p>a</p>')).updatedAt).toBe(saved.updatedAt);
  });

  it('refuses a description too large to sync, and keeps the old one', async () => {
    const list = await repos.todos.createList('Study');
    const item = await repos.todos.addItem(list.id, 'graphs');
    await repos.todos.setDescription(item.id, '<p>short</p>');
    // 25,000 characters, but 75,000 bytes: the server counts bytes.
    await expect(repos.todos.setDescription(item.id, `<p>${'अ'.repeat(25_000)}</p>`)).rejects.toThrow('Too long to save');
    expect((await repos.todos.getItem(item.id))?.description).toBe('<p>short</p>');
    // The most text the editor takes fits, even in a script that needs 3 bytes a character.
    await repos.todos.setDescription(item.id, `<p>${'अ'.repeat(MAX_DESCRIPTION_LENGTH)}</p>`);
  });
});

describe('goal checklists (FR-8.4)', () => {
  const newGoal = async (name: string) => {
    const label = await repos.labels.create(name, '#000000');
    return repos.goals.save({ labelId: label.id, startDate: '2026-12-18', endDate: '2026-12-23' });
  };

  it("keeps a goal's items under the goal, out of the todo lists", async () => {
    const dsa = await newGoal('dsa');
    const lld = await newGoal('lld');
    const graphs = await repos.todos.addItem(dsa.id, 'graphs', null, 120);
    await repos.todos.addItem(dsa.id, 'heaps', null, 60);
    await repos.todos.addItem(lld.id, 'parking lot', null, 60);
    await repos.todos.setDone(graphs.id, true);

    expect((await repos.todos.listItems(dsa.id)).map((i) => i.text)).toEqual(['heaps', 'graphs']);
    expect(await repos.todos.counts()).toEqual({ [dsa.id]: { done: 1, total: 2 }, [lld.id]: { done: 0, total: 1 } });
    expect(await repos.todos.listLists()).toEqual([]);
  });

  it('keeps the checklist when the goal is edited, and deletes it with the goal', async () => {
    const dsa = await newGoal('dsa');
    const lld = await newGoal('lld');
    const graphs = await repos.todos.addItem(dsa.id, 'graphs', null, 120);
    const parking = await repos.todos.addItem(lld.id, 'parking lot', null, 60);
    await repos.goals.save({ ...dsa, endDate: '2026-12-30' });
    expect(await repos.todos.listItems(dsa.id)).toHaveLength(1);

    await repos.goals.delete(dsa.id);
    expect(await repos.goals.get(dsa.id)).toBeUndefined();
    expect(await db.pendingChanges.get(['todoItem', graphs.id])).toMatchObject({ deleted: true });
    expect(await repos.todos.getItem(graphs.id)).toBeUndefined();
    expect(await repos.todos.getItem(parking.id)).toBeDefined();
    await expect(repos.todos.addItem(dsa.id, 'late', null, 60)).rejects.toThrow('no longer exists');
  });

  it('needs hours on every item, kept through other edits (FR-8.2)', async () => {
    const dsa = await newGoal('dsa');
    await expect(repos.todos.addItem(dsa.id, 'graphs')).rejects.toThrow('Enter the hours');
    await expect(repos.todos.addItem(dsa.id, 'graphs', null, 0)).rejects.toThrow('Enter the hours');
    await expect(repos.todos.addItem(dsa.id, 'graphs', null, 60_001)).rejects.toThrow('Keep the hours to 1000');
    expect(await repos.todos.listItems(dsa.id)).toEqual([]);

    const graphs = await repos.todos.addItem(dsa.id, 'graphs', null, 90);
    await repos.todos.editItem(graphs.id, 'graphs and trees');
    await repos.todos.setDone(graphs.id, true);
    await repos.todos.setDescription(graphs.id, '<p>BFS</p>');
    expect((await repos.todos.getItem(graphs.id))?.durationMin).toBe(90);

    await repos.todos.setDuration(graphs.id, 150);
    expect((await repos.todos.getItem(graphs.id))?.durationMin).toBe(150);
    await expect(repos.todos.setDuration(graphs.id, 0)).rejects.toThrow('Enter the hours');
  });

  it("doesn't ask for hours on a todo list", async () => {
    const list = await repos.todos.createList('Shopping');
    expect(await repos.todos.addItem(list.id, 'milk')).not.toHaveProperty('durationMin');
  });
});

describe('completing goals (FR-8.6)', () => {
  const dates = { startDate: '2026-12-01', endDate: '2026-12-31' };

  it('marks a goal complete and opens it again', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const goal = await repos.goals.save({ labelId: label.id, ...dates });
    await db.pendingChanges.clear();

    const completed = await repos.goals.setCompleted(goal.id, true);
    expect(completed.completedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await db.pendingChanges.get(['goal', goal.id])).toMatchObject({ updatedAt: completed.updatedAt, deleted: false });
    // Completing it twice changes nothing.
    expect(await repos.goals.setCompleted(goal.id, true)).toEqual(completed);

    expect(await repos.goals.setCompleted(goal.id, false)).not.toHaveProperty('completedOn');
    expect(await repos.goals.get(goal.id)).not.toHaveProperty('completedOn');
  });

  it("stays complete, and keeps an older goal's target, when it is edited", async () => {
    const label = await repos.labels.create('fr', '#000000');
    const goal = await repos.goals.save({ labelId: label.id, ...dates });
    await db.goals.update(goal.id, { targetMin: 600 });
    const { completedOn } = await repos.goals.setCompleted(goal.id, true);
    await repos.goals.save({ id: goal.id, labelId: label.id, startDate: '2026-12-02', endDate: '2026-12-20' });
    expect(await repos.goals.get(goal.id)).toMatchObject({ completedOn, targetMin: 600, endDate: '2026-12-20' });
  });

  it('opens again alongside a later goal with the same label', async () => {
    const label = await repos.labels.create('fr', '#000000');
    const first = await repos.goals.save({ labelId: label.id, ...dates });
    await repos.goals.setCompleted(first.id, true);
    await repos.goals.save({ labelId: label.id, ...dates });
    expect(await repos.goals.setCompleted(first.id, false)).not.toHaveProperty('completedOn');
  });

  it('refuses a goal that was deleted', async () => {
    await expect(repos.goals.setCompleted('gone', true)).rejects.toThrow('no longer exists');
  });
});

describe('completing checklists (FR-12.7)', () => {
  const today = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/);

  it('completes a todo list once every item is ticked, and opens it again otherwise', async () => {
    const list = await repos.todos.createList('Trip');
    const tent = await repos.todos.addItem(list.id, 'tent');
    const stove = await repos.todos.addItem(list.id, 'stove');
    await repos.todos.setDone(tent.id, true);
    expect(await repos.todos.getList(list.id)).not.toHaveProperty('completedOn');

    await repos.todos.setDone(stove.id, true);
    expect(await repos.todos.getList(list.id)).toMatchObject({ completedOn: today });
    expect(await repos.todos.renameList(list.id, 'Camping')).toMatchObject({ completedOn: today });

    await repos.todos.setDone(stove.id, false);
    expect(await repos.todos.getList(list.id)).not.toHaveProperty('completedOn');

    // Adding an item opens it again; deleting the last open one completes it.
    await repos.todos.setDone(stove.id, true);
    const lamp = await repos.todos.addItem(list.id, 'lamp');
    expect(await repos.todos.getList(list.id)).not.toHaveProperty('completedOn');
    await repos.todos.deleteItems([lamp.id]);
    expect(await repos.todos.getList(list.id)).toMatchObject({ completedOn: today });
  });

  it("completes a goal's checklist apart from the goal itself", async () => {
    const label = await repos.labels.create('dsa', '#000000');
    const goal = await repos.goals.save({ labelId: label.id, startDate: '2026-12-18', endDate: '2026-12-23' });
    const graphs = await repos.todos.addItem(goal.id, 'graphs', null, 60);
    await repos.todos.setDone(graphs.id, true);
    expect(await repos.goals.get(goal.id)).toMatchObject({ checklistCompletedOn: today });
    expect(await repos.goals.get(goal.id)).not.toHaveProperty('completedOn');

    // Editing, completing and reopening the goal leave its checklist as it was.
    await repos.goals.save({ id: goal.id, labelId: label.id, startDate: '2026-12-18', endDate: '2026-12-30' });
    await repos.goals.setCompleted(goal.id, true);
    expect(await repos.goals.setCompleted(goal.id, false)).toMatchObject({ checklistCompletedOn: today });

    await repos.todos.setDone(graphs.id, false);
    expect(await repos.goals.get(goal.id)).not.toHaveProperty('checklistCompletedOn');
  });
});

describe('sub-objectives (FR-8.4)', () => {
  const newGoal = async () => {
    const label = await repos.labels.create('dsa', '#000000');
    return repos.goals.save({ labelId: label.id, startDate: '2026-12-18', endDate: '2026-12-23' });
  };

  it('adds them under an objective, one level deep, and counts only objectives', async () => {
    const goal = await newGoal();
    const graphs = await repos.todos.addItem(goal.id, 'graphs', null, 60);
    const bfs = await repos.todos.addItem(goal.id, 'bfs', null, 30, graphs.id);
    expect(bfs).toMatchObject({ parentId: graphs.id, listId: goal.id, durationMin: 30 });
    await expect(repos.todos.addItem(goal.id, 'deeper', null, 30, bfs.id)).rejects.toThrow('can’t have its own');
    await expect(repos.todos.addItem(goal.id, 'lost', null, 30, 'gone')).rejects.toThrow('no longer exists');
    expect(await repos.todos.counts()).toEqual({ [goal.id]: { done: 0, total: 1 } });
  });

  it('ticks an objective once all its subs are ticked, and the other way round', async () => {
    const goal = await newGoal();
    const graphs = await repos.todos.addItem(goal.id, 'graphs', null, 60);
    const bfs = await repos.todos.addItem(goal.id, 'bfs', null, 30, graphs.id);
    const dfs = await repos.todos.addItem(goal.id, 'dfs', null, 30, graphs.id);

    await repos.todos.setDone(bfs.id, true);
    expect(await repos.todos.getItem(graphs.id)).toMatchObject({ done: false });
    await repos.todos.setDone(dfs.id, true);
    expect(await repos.todos.getItem(graphs.id)).toMatchObject({ done: true });
    expect(await repos.goals.get(goal.id)).toHaveProperty('checklistCompletedOn');

    // A new sub opens its objective again.
    const dijkstra = await repos.todos.addItem(goal.id, 'dijkstra', null, 30, graphs.id);
    expect(await repos.todos.getItem(graphs.id)).toMatchObject({ done: false });
    expect(await repos.goals.get(goal.id)).not.toHaveProperty('checklistCompletedOn');

    // Ticking the objective ticks its subs; unticking it unticks them.
    await repos.todos.setDone(graphs.id, true);
    expect((await repos.todos.listItems(goal.id)).every((i) => i.done)).toBe(true);
    await repos.todos.setDone(graphs.id, false);
    expect((await repos.todos.listItems(goal.id)).some((i) => i.done)).toBe(false);

    // Deleting the last open sub ticks the objective.
    await repos.todos.setDone(bfs.id, true);
    await repos.todos.setDone(dfs.id, true);
    await repos.todos.deleteItems([dijkstra.id]);
    expect(await repos.todos.getItem(graphs.id)).toMatchObject({ done: true });
  });

  it('deletes the subs with their objective', async () => {
    const goal = await newGoal();
    const graphs = await repos.todos.addItem(goal.id, 'graphs', null, 60);
    const bfs = await repos.todos.addItem(goal.id, 'bfs', null, 30, graphs.id);
    const heaps = await repos.todos.addItem(goal.id, 'heaps', null, 60);
    await repos.todos.deleteItems([graphs.id]);
    expect(await repos.todos.getItem(bfs.id)).toBeUndefined();
    expect(await db.pendingChanges.get(['todoItem', bfs.id])).toMatchObject({ deleted: true });
    expect(await repos.todos.getItem(heaps.id)).toBeDefined();
  });
});
