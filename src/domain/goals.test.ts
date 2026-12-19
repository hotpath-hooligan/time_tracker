import { describe, expect, it } from 'vitest';
import { goalLabelIds, goalName, takesTasksOn } from './goals';

describe('goalLabelIds (FR-8.2)', () => {
  it('lists the first label, then the others', () => {
    expect(goalLabelIds({ labelId: 'fr' })).toEqual(['fr']);
    expect(goalLabelIds({ labelId: 'fr', otherLabelIds: ['books', 'films'] })).toEqual(['fr', 'books', 'films']);
  });
  it('lists a label once, if an older app made one of the others the first', () => {
    expect(goalLabelIds({ labelId: 'books', otherLabelIds: ['books', 'films'] })).toEqual(['books', 'films']);
  });
});

describe('goalName', () => {
  it("is the goal's own, or its label's for a goal from before names", () => {
    expect(goalName({ name: 'Pass B1' }, { name: 'french' })).toBe('Pass B1');
    expect(goalName({}, { name: 'french' })).toBe('french');
    expect(goalName({}, undefined)).toBe('Goal');
  });
});

describe('takesTasksOn (FR-8.3)', () => {
  const goal = { startDate: '2026-12-01', endDate: '2026-12-10' };
  it('is true on its days, the first and last included', () => {
    const dates = ['2026-11-30', '2026-12-01', '2026-12-10', '2026-12-11'];
    expect(dates.map((d) => takesTasksOn(goal, d))).toEqual([false, true, true, false]);
  });
  it('is false once it is completed', () => {
    expect(takesTasksOn({ ...goal, completedOn: '2026-12-05' }, '2026-12-04')).toBe(false);
  });
});
