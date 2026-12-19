import { describe, expect, it } from 'vitest';
import { goalLabelIds, goalName } from './goals';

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
