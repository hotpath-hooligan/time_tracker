import { describe, expect, it } from 'vitest';
import { SLEEP } from './systemLabels';
import { matchingTasks, pastTasks, sameNamedTask, taskName } from './taskNames';

const labelOf = (id: string) => ({ fr: { name: 'French' }, read: { name: 'Reading' } })[id];
const past = pastTasks(
  [
    { name: 'Chapter 3', labelId: 'fr', goalId: 'b1' },
    { labelId: 'read' },
    { name: 'chapter 3', labelId: 'read' },
    { name: 'French film', labelId: 'fr' },
    { labelId: 'fr', goalId: 'b1' },
    { labelId: 'gone' },
  ],
  labelOf,
);
const names = (text: string, max?: number) => matchingTasks(past, text, max).map((p) => p.name);

describe('taskName (FR-2.1)', () => {
  it("is the task's own, or its label's", () => {
    expect(taskName({ name: 'Chapter 3' }, { name: 'French' })).toBe('Chapter 3');
    expect(taskName({}, { name: 'French' })).toBe('French');
    expect(taskName({}, undefined)).toBeUndefined();
  });
});

describe('earlier names (FR-4.5)', () => {
  it('have the label and goal of the latest task of that name, and the label name for one without', () => {
    expect(past).toEqual([
      { name: 'Chapter 3', labelId: 'fr', goalId: 'b1' },
      { name: 'Reading', labelId: 'read', goalId: undefined },
      { name: 'French film', labelId: 'fr', goalId: undefined },
      { name: 'French', labelId: 'fr', goalId: 'b1' },
    ]);
  });
  it('have its Track time, which an everyday label never turns off', () => {
    const tasks = [
      { name: 'Walk', labelId: 'fr', noTimer: true },
      { name: 'Walk', labelId: 'fr' },
      { name: 'Lunch', labelId: 'read', tracked: false },
      { name: 'Nap', labelId: SLEEP.id, tracked: false },
    ];
    expect(pastTasks(tasks, labelOf).map((p) => p.noTimer ?? false)).toEqual([true, true, false]);
  });
  it('match anywhere in the name, those that start with the text first', () => {
    expect(names('R')).toEqual(['Reading', 'Chapter 3', 'French film', 'French']);
    expect(names(' FILM')).toEqual(['French film']);
    expect(names('xyz')).toEqual([]);
  });
  it('are the latest ones with no text', () => {
    expect(names('', 2)).toEqual(['Chapter 3', 'Reading']);
  });
  it('are found by the whole name, in any case', () => {
    expect(sameNamedTask(past, 'chapter 3 ')?.goalId).toBe('b1');
    expect(sameNamedTask(past, 'chapter')).toBeUndefined();
    expect(sameNamedTask(past, '')).toBeUndefined();
  });
});
