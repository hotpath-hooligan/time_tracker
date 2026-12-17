import { describe, expect, it } from 'vitest';
import { timeline, type TimelineItem } from './timeline';

const b = (start: string, end: string) => {
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  return { id: start, startMin: m(start), endMin: m(end) };
};
const shape = (items: TimelineItem<ReturnType<typeof b>>[]) =>
  items.map((i) => (i.kind === 'block' ? `block ${i.block.id}` : `gap ${i.endMin - i.startMin}`));

describe('timeline', () => {
  const day = [b('09:00', '11:00'), b('07:00', '07:45'), b('11:00', '12:00'), b('12:05', '13:00')];

  it('sorts the blocks and shows free time of 15 minutes or more between them', () => {
    expect(shape(timeline(day))).toEqual(['block 07:00', 'gap 75', 'block 09:00', 'block 11:00', 'block 12:05']);
  });

  it('is empty on a day with no blocks', () => {
    expect(timeline([])).toEqual([]);
  });
});
