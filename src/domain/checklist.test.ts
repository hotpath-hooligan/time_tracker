import { describe, expect, it } from 'vitest';
import { groupItems, isChecklistDone, itemHoursMin } from './checklist';

const item = (id: string, extra: { parentId?: string; done?: boolean; createdAt?: number } = {}) => ({
  id,
  done: false,
  createdAt: 0,
  ...extra,
});

describe('checklist (FR-8.4, FR-12.7)', () => {
  it('groups subs under their objective in the order they were added, and keeps orphans on top', () => {
    const { top, subsOf } = groupItems([
      item('a'),
      item('b2', { parentId: 'a', createdAt: 2 }),
      item('b1', { parentId: 'a', createdAt: 1 }),
      item('orphan', { parentId: 'gone' }),
    ]);
    expect(top.map((i) => i.id)).toEqual(['a', 'orphan']);
    expect(subsOf.get('a')?.map((i) => i.id)).toEqual(['b1', 'b2']);
  });

  it('is done once every item is ticked', () => {
    expect(isChecklistDone([])).toBe(false);
    expect(isChecklistDone([item('a', { done: true }), item('b')])).toBe(false);
    // An objective goes by its subs.
    expect(isChecklistDone([item('a'), item('b', { parentId: 'a', done: true })])).toBe(true);
  });

  it("gives an objective its subs' total hours", () => {
    expect(itemHoursMin({ durationMin: 60 }, undefined)).toBe(60);
    expect(itemHoursMin({ durationMin: 60 }, [{ durationMin: 20 }, { durationMin: 25 }])).toBe(45);
    expect(itemHoursMin({ durationMin: 60 }, [{ durationMin: 20 }, {}])).toBeUndefined();
  });
});
