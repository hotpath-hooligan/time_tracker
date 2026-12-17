import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUserDb } from '../db/current';
import { repos } from '../db/repositories';
import { timer } from './timerService';

vi.mock('../platform', () => ({
  isNative: false,
  getTimerAlerts: () => ({ replace: async () => {}, onForegroundAlert: () => {} }),
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: () => {} } }));

const MIN = 60_000;
const at = (day: number, hour: number, min = 0) => new Date(2026, 11, day, hour, min).getTime();

describe('timer cycle across stops and task switches', () => {
  let taskA: string;
  let taskB: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    openUserDb(`test-${crypto.randomUUID()}`);
    const label = await repos.labels.create('study', '#000000');
    const task = async (date: string, startMin: number, endMin: number) =>
      (await repos.days.saveTask({ date, labelId: label.id, startMin, endMin })).id;
    taskA = await task('2026-12-15', 9 * 60, 12 * 60);
    taskB = await task('2026-12-15', 12 * 60, 18 * 60);
  });
  afterEach(() => vi.useRealTimers());

  /** Runs one full focus and its short break on `task`, starting at `start`. */
  async function focusAndBreak(task: string, start: number) {
    vi.setSystemTime(start);
    await timer.start(task);
    vi.setSystemTime(start + 30 * MIN);
    await timer.reconcile();
    expect((await repos.activeTimer.get())?.phase).toBe('ready');
  }

  const cycle = async () => (await repos.activeTimer.get())?.focusCountInCycle;

  it('carries on after Stop', async () => {
    await focusAndBreak(taskA, at(15, 9));
    await timer.stop();
    expect(await repos.activeTimer.get()).toBeNull();

    vi.setSystemTime(at(15, 10));
    await timer.start(taskA);
    expect(await cycle()).toBe(1); // this is session 2
  });

  it('carries on when switching to another task, from Break over or mid-focus', async () => {
    await focusAndBreak(taskA, at(15, 9));
    vi.setSystemTime(at(15, 10));
    await timer.start(taskB); // a task can start before its slot
    expect(await cycle()).toBe(1);

    // Switching mid-focus: the unfinished focus is saved, but doesn't count toward the cycle.
    vi.setSystemTime(at(15, 10, 10));
    await timer.start(taskA);
    expect(await cycle()).toBe(1);
  });

  it('gives the long break after the 4th focus, even with stops and switches between', async () => {
    await focusAndBreak(taskA, at(15, 9));
    await timer.stop();
    await focusAndBreak(taskB, at(15, 10));
    await focusAndBreak(taskA, at(15, 11));
    await timer.stop();
    vi.setSystemTime(at(15, 13));
    await timer.start(taskB);
    expect(await repos.activeTimer.get()).toMatchObject({ focusCountInCycle: 3, nextBreakPhase: 'longBreak' });
  });

  it('refuses to start a task whose slot is over, leaving the running timer alone', async () => {
    vi.setSystemTime(at(15, 11, 50));
    await timer.start(taskB);
    const running = await repos.activeTimer.get();

    vi.setSystemTime(at(15, 12, 5)); // task A's slot ended at 12:00; B's focus runs to 12:15
    await expect(timer.start(taskA)).rejects.toThrow(/slot is over/);
    expect(await repos.activeTimer.get()).toEqual(running);
    expect(await repos.focus.listForTask(taskB)).toEqual([]);
  });

  it('starts a new cycle on a new day', async () => {
    await focusAndBreak(taskA, at(15, 9));
    await timer.stop();
    const label = (await repos.labels.list())[0];
    const tomorrow = (await repos.days.saveTask({ date: '2026-12-16', labelId: label.id, startMin: 540, endMin: 720 })).id;

    vi.setSystemTime(at(16, 9));
    await timer.start(tomorrow);
    expect(await cycle()).toBe(0);
  });
});
