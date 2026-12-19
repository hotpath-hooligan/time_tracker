import { describe, expect, it } from 'vitest';
import {
  findOverlap,
  formatDuration,
  formatHHmm,
  hoursValue,
  isValidRange,
  parseHHmm,
  parseHours,
  rangesOverlap,
  splitAtMidnight,
} from './time';

describe('time helpers', () => {
  it('reads hours as typed, and writes them back', () => {
    expect(parseHours('2')).toBe(120);
    expect(parseHours('1.5')).toBe(90);
    expect(parseHours('.25')).toBe(15);
    for (const bad of ['', ' ', '0', '-1', 'two', '0.001', 'Infinity']) expect(parseHours(bad)).toBeNull();
    expect(hoursValue(90)).toBe('1.5');
    for (let min = 1; min <= 600; min++) expect(parseHours(hoursValue(min))).toBe(min);
  });

  it('parses and formats HH:mm', () => {
    expect(parseHHmm('07:30')).toBe(450);
    expect(formatHHmm(450)).toBe('07:30');
    expect(formatHHmm(1440)).toBe('24:00');
    expect(() => parseHHmm('24:00')).toThrow();
    expect(() => parseHHmm('7:30')).toThrow();
  });

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(80.9)).toBe('1h 20m');
  });

  it('validates same-day ranges (FR-2.2)', () => {
    expect(isValidRange({ startMin: 0, endMin: 1440 })).toBe(true);
    expect(isValidRange({ startMin: 600, endMin: 600 })).toBe(false);
    expect(isValidRange({ startMin: 1380, endMin: 60 })).toBe(false); // crosses midnight
    expect(isValidRange({ startMin: 0, endMin: 1441 })).toBe(false);
  });

  it('treats touching ranges as not overlapping (FR-2.3)', () => {
    expect(rangesOverlap({ startMin: 540, endMin: 600 }, { startMin: 600, endMin: 660 })).toBe(false);
    expect(rangesOverlap({ startMin: 540, endMin: 610 }, { startMin: 600, endMin: 660 })).toBe(true);
    const others = [{ id: 'a', startMin: 540, endMin: 600 }];
    expect(findOverlap({ startMin: 570, endMin: 630 }, others)?.id).toBe('a');
  });

  it('splits a range that runs past midnight (FR-4.4)', () => {
    expect(splitAtMidnight({ startMin: 1380, endMin: 120 })).toEqual({
      thisDay: { startMin: 1380, endMin: 1440 },
      nextDay: { startMin: 0, endMin: 120 },
    });
    expect(splitAtMidnight({ startMin: 1380, endMin: 0 })).toEqual({
      thisDay: { startMin: 1380, endMin: 1440 },
      nextDay: null,
    });
    expect(splitAtMidnight({ startMin: 540, endMin: 600 })).toBeNull();
    expect(splitAtMidnight({ startMin: 540, endMin: 540 })).toBeNull();
  });
});
