import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startFocus } from '../domain/timer';
import { DEFAULT_TIMER_SETTINGS, isTaskTracked, MAX_DESCRIPTION_LENGTH } from '../domain/types';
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

  it('saves a task that runs past midnight as two tasks, or neither (FR-4.4)', async () => {
    const label = await repos.labels.create('maths', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-31', labelId: label.id, startMin: 1380, endMin: 120 });

    expect(task).toMatchObject({ date: '2026-12-31', startMin: 1380, endMin: 1440 });
    expect(await repos.days.listTasks('2027-01-01')).toMatchObject([{ labelId: label.id, startMin: 0, endMin: 120 }]);
    expect((await repos.days.getPlan('2027-01-01'))?.edited).toBe(true);

    // The next day's 01:00 is taken, so the whole save fails and nothing new is written.
    await repos.days.saveTask({ date: '2027-01-02', labelId: label.id, startMin: 30, endMin: 90 });
    await expect(
      repos.days.saveTask({ date: '2027-01-01', labelId: label.id, startMin: 1320, endMin: 60 }),
    ).rejects.toThrow('The part after midnight overlaps maths 00:30–01:30 on Sat 2 Jan');
    expect(await repos.days.listTasks('2027-01-01')).toHaveLength(1);
  });

  it('refuses routine tasks that run past midnight (FR-4.4)', async () => {
    const label = await repos.labels.create('maths', '#000000');
    await expect(repos.routine.saveTask({ labelId: label.id, startMin: 1380, endMin: 120 })).rejects.toThrow(
      "Routine tasks can't cross midnight",
    );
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

describe('label time tracking (FR-2.6)', () => {
  it('tracks new labels unless told not to; older labels without the field count as tracked', async () => {
    const study = await repos.labels.create('study', '#000000');
    const lunch = await repos.labels.create('lunch', '#000000', false);
    expect(study.tracked).toBe(true);
    expect(lunch.tracked).toBe(false);

    const { isTracked } = await import('../domain/types');
    await db.labels.put({ id: 'lbl:old', name: 'old', color: '#000000', updatedAt: 1 });
    expect(isTracked(await db.labels.get('lbl:old'))).toBe(true);
  });

  it('switches tracking and records the change for sync', async () => {
    const lunch = await repos.labels.create('lunch', '#000000');
    await repos.labels.setTracked(lunch.id, false);
    expect((await db.labels.get(lunch.id))?.tracked).toBe(false);
    expect(await db.pendingChanges.get(['label', lunch.id])).toBeDefined();
  });

  it('refuses to stop tracking a label that has goals', async () => {
    const study = await repos.labels.create('study', '#000000');
    await repos.goals.save({ labelId: study.id, targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-31' });
    await expect(repos.labels.setTracked(study.id, false)).rejects.toThrow('has goals');
    expect((await db.labels.get(study.id))?.tracked).toBe(true);
  });
});

describe('task time tracking (FR-2.7)', () => {
  it('turns tracking off for one day task, and copies a routine task setting when applied', async () => {
    const label = await repos.labels.create('lld', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-13', labelId: label.id, startMin: 1080, endMin: 1170 });
    const off = await repos.days.saveTask({ ...task, tracked: false });
    expect(isTaskTracked(off, label)).toBe(false);
    await expect(repos.focus.addManual(off.id, 10, '2026-12-13')).rejects.toThrow('not tracked');

    await repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600, tracked: false });
    await repos.days.applyRoutine(['2026-12-14']);
    expect((await repos.days.listTasks('2026-12-14'))[0].tracked).toBe(false);
    expect(await repos.goals.listDayTasksForLabel(label.id, '2026-12-13', '2026-12-14')).toEqual([]);
  });

  it('keeps the setting on both parts of a task that runs past midnight', async () => {
    const label = await repos.labels.create('lld', '#000000');
    await repos.days.saveTask({ date: '2026-12-13', labelId: label.id, startMin: 1380, endMin: 60, tracked: false });
    expect((await repos.days.listTasks('2026-12-14'))[0].tracked).toBe(false);
  });

  it('refuses to turn off a task with focus recorded', async () => {
    const label = await repos.labels.create('lld', '#000000');
    const task = await repos.days.saveTask({ date: '2026-12-13', labelId: label.id, startMin: 1080, endMin: 1170 });
    await repos.focus.addManual(task.id, 10, '2026-12-13');
    await expect(repos.days.saveTask({ ...task, tracked: false })).rejects.toThrow('focus time recorded');
  });
});

describe('adjusting time by hand (FR-7.3)', () => {
  const today = '2026-12-11';

  async function taskOn(date: string, track = true) {
    const label = await repos.labels.create(track ? 'study' : 'lunch', '#000000', track);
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

  it('rejects untracked labels and bad minute values', async () => {
    const lunch = await taskOn('2026-12-09', false);
    await expect(repos.focus.addManual(lunch.id, 30, today)).rejects.toThrow('not tracked');
    const task = await repos.days.saveTask({ date: '2026-12-10', labelId: 'lbl:lunch', startMin: 0, endMin: 60 });
    await repos.labels.create('study', '#000000');
    await repos.days.saveTask({ ...task, labelId: 'lbl:study' });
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
    return repos.goals.save({ labelId: label.id, targetMin: 300, startDate: '2026-12-18', endDate: '2026-12-23' });
  };

  it("keeps a goal's items under the goal, out of the todo lists", async () => {
    const dsa = await newGoal('dsa');
    const lld = await newGoal('lld');
    const graphs = await repos.todos.addItem(dsa.id, 'graphs');
    await repos.todos.addItem(dsa.id, 'heaps');
    await repos.todos.addItem(lld.id, 'parking lot');
    await repos.todos.setDone(graphs.id, true);

    expect((await repos.todos.listItems(dsa.id)).map((i) => i.text)).toEqual(['heaps', 'graphs']);
    expect(await repos.todos.counts()).toEqual({ [dsa.id]: { done: 1, total: 2 }, [lld.id]: { done: 0, total: 1 } });
    expect(await repos.todos.listLists()).toEqual([]);
  });

  it('keeps the checklist when the goal is edited, and deletes it with the goal', async () => {
    const dsa = await newGoal('dsa');
    const lld = await newGoal('lld');
    const graphs = await repos.todos.addItem(dsa.id, 'graphs');
    const parking = await repos.todos.addItem(lld.id, 'parking lot');
    await repos.goals.save({ ...dsa, targetMin: 600 });
    expect(await repos.todos.listItems(dsa.id)).toHaveLength(1);

    await repos.goals.delete(dsa.id);
    expect(await repos.goals.get(dsa.id)).toBeUndefined();
    expect(await db.pendingChanges.get(['todoItem', graphs.id])).toMatchObject({ deleted: true });
    expect(await repos.todos.getItem(graphs.id)).toBeUndefined();
    expect(await repos.todos.getItem(parking.id)).toBeDefined();
    await expect(repos.todos.addItem(dsa.id, 'late')).rejects.toThrow('no longer exists');
  });
});
