import { MINUTES_PER_DAY, type TimeRange } from './time';
import type { ISODate } from './types';

/**
 * One row of a day laid out as a timeline: a block, or time no block covers. A gap is `past` once
 * it is over: the time in it is unknown rather than free (FR-13.1).
 */
export type TimelineItem<T> =
  | { kind: 'block'; block: T }
  | { kind: 'gap'; startMin: number; endMin: number; past: boolean };

export type Gap = Extract<TimelineItem<unknown>, { kind: 'gap' }>;

/** Free time shorter than this isn't shown: a few minutes between blocks is just a changeover. */
export const MIN_GAP_MIN = 15;

/** The time from `from` to `to`: the part before `nowMin` is past, the rest still to come. */
function gapsBetween(from: number, to: number, nowMin: number): Gap[] {
  const split = Math.min(Math.max(nowMin, from), to);
  const parts: Gap[] = [
    { kind: 'gap', startMin: from, endMin: split, past: true },
    { kind: 'gap', startMin: split, endMin: to, past: false },
  ];
  return parts.filter((g) => g.endMin - g.startMin >= MIN_GAP_MIN);
}

/**
 * FR-13.2: lays out a day's blocks (which don't overlap) in time order, with the time around them
 * from 00:00 to 24:00. Gaps that have ended by `nowMin` are past: pass 0 for a day to come and
 * 1440 for a day gone (dayElapsedMin). A gap that `nowMin` falls in is split there.
 */
export function timeline<T extends TimeRange>(blocks: T[], nowMin = 0): TimelineItem<T>[] {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin);
  const items: TimelineItem<T>[] = [];
  let freeFrom = 0;
  for (const block of sorted) {
    items.push(...gapsBetween(freeFrom, block.startMin, nowMin));
    items.push({ kind: 'block', block });
    freeFrom = Math.max(freeFrom, block.endMin);
  }
  items.push(...gapsBetween(freeFrom, MINUTES_PER_DAY, nowMin));
  return items;
}

/** FR-13.1: a day's unknown time: the stretches no block covers that have passed by `nowMin`. */
export function unknownTime(blocks: TimeRange[], nowMin: number): TimeRange[] {
  return timeline(blocks, nowMin).flatMap((i) =>
    i.kind === 'gap' && i.past ? [{ startMin: i.startMin, endMin: i.endMin }] : [],
  );
}

/** How much of a day has gone, in minutes: all of a past day, none of a future one, today up to now. */
export function dayElapsedMin(date: ISODate, today: ISODate, nowMin: number): number {
  if (date < today) return MINUTES_PER_DAY;
  if (date > today) return 0;
  return nowMin;
}
