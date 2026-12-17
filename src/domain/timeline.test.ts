import { describe, expect, it } from 'vitest';
import { dayElapsedMin, timeline, unknownTime, type TimelineItem } from './timeline';

const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const b = (start: string, end: string) => ({ id: start, startMin: m(start), endMin: m(end) });
const shape = (items: TimelineItem<ReturnType<typeof b>>[]) =>
  items.map((i) => (i.kind === 'block' ? `block ${i.block.id}` : `${i.past ? 'unknown' : 'free'} ${i.endMin - i.startMin}`));

describe('timeline', () => {
  const day = [b('09:00', '11:00'), b('07:00', '07:45'), b('11:00', '12:00'), b('12:05', '13:00')];

  it('sorts the blocks and shows the free time of 15 minutes or more around them, over the whole day', () => {
    expect(shape(timeline(day))).toEqual([
      'free 420',
      'block 07:00',
      'free 75',
      'block 09:00',
      'block 11:00',
      'block 12:05',
      'free 660',
    ]);
  });

  it('marks the gaps of a day gone as unknown', () => {
    expect(shape(timeline(day, 1440))).toEqual([
      'unknown 420',
      'block 07:00',
      'unknown 75',
      'block 09:00',
      'block 11:00',
      'block 12:05',
      'unknown 660',
    ]);
  });

  it('splits the gap the current time falls in', () => {
    expect(shape(timeline(day, m('18:00')))).toEqual([
      'unknown 420',
      'block 07:00',
      'unknown 75',
      'block 09:00',
      'block 11:00',
      'block 12:05',
      'unknown 300',
      'free 360',
    ]);
  });

  it('drops either side of the split when it is under 15 minutes', () => {
    expect(shape(timeline([b('09:00', '17:00')], m('17:10')))).toEqual(['unknown 540', 'block 09:00', 'free 410']);
    expect(shape(timeline([b('09:00', '17:00')], m('23:50')))).toEqual(['unknown 540', 'block 09:00', 'unknown 410']);
  });

  it('is one gap on a day with no blocks', () => {
    expect(shape(timeline([]))).toEqual(['free 1440']);
  });

  it('starts and ends with a block that touches midnight', () => {
    expect(shape(timeline([b('00:00', '07:00'), { id: 'late', startMin: m('22:00'), endMin: 1440 }], 1440))).toEqual([
      'block 00:00',
      'unknown 900',
      'block late',
    ]);
  });
});

describe('unknownTime', () => {
  it('lists the gaps that have passed', () => {
    expect(unknownTime([b('09:00', '12:00')], m('15:00'))).toEqual([
      { startMin: 0, endMin: m('09:00') },
      { startMin: m('12:00'), endMin: m('15:00') },
    ]);
  });

  it('is nothing for a day to come', () => {
    expect(unknownTime([b('09:00', '12:00')], 0)).toEqual([]);
  });
});

describe('dayElapsedMin', () => {
  it('is all of a past day, none of a future one, and today up to now', () => {
    expect(dayElapsedMin('2026-12-17', '2026-12-18', 600)).toBe(1440);
    expect(dayElapsedMin('2026-12-19', '2026-12-18', 600)).toBe(0);
    expect(dayElapsedMin('2026-12-18', '2026-12-18', 600)).toBe(600);
  });
});
