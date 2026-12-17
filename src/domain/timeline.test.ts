import { describe, expect, it } from 'vitest';
import { timeline, type TimelineItem } from './timeline';

const b = (start: string, end: string) => {
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  return { id: start, startMin: m(start), endMin: m(end) };
};
const shape = (items: TimelineItem<ReturnType<typeof b>>[]) =>
  items.map((i) => (i.kind === 'block' ? `block ${i.block.id}` : i.kind === 'gap' ? `gap ${i.endMin - i.startMin}` : `now ${i.min}`));

describe('timeline', () => {
  const day = [b('09:00', '11:00'), b('07:00', '07:45'), b('11:00', '12:00'), b('12:05', '13:00')];

  it('sorts the blocks and shows free time of 15 minutes or more between them', () => {
    expect(shape(timeline(day))).toEqual(['block 07:00', 'gap 75', 'block 09:00', 'block 11:00', 'block 12:05']);
  });

  it('leaves the current time out when it falls inside a block', () => {
    expect(shape(timeline(day, 10 * 60))).toEqual(shape(timeline(day)));
  });

  it('puts the current time in free time, and counts only the free time still to come', () => {
    expect(shape(timeline(day, 8 * 60 + 20))).toEqual(['block 07:00', 'now 500', 'gap 40', 'block 09:00', 'block 11:00', 'block 12:05']);
  });

  it('drops the gap when less than 15 minutes of it is left', () => {
    expect(shape(timeline(day, 8 * 60 + 50))).toEqual(['block 07:00', 'now 530', 'block 09:00', 'block 11:00', 'block 12:05']);
  });

  it('puts the current time before the first block or after the last', () => {
    expect(shape(timeline(day, 6 * 60))[0]).toBe('now 360');
    expect(shape(timeline(day, 20 * 60)).at(-1)).toBe('now 1200');
  });

  it('treats a block as over at its end minute', () => {
    expect(shape(timeline(day, 13 * 60)).at(-1)).toBe('now 780');
  });

  it('shows no current time on a day with no blocks', () => {
    expect(timeline([], 600)).toEqual([]);
  });
});
