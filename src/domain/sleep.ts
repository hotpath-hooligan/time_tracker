// FR-13.5: the night's sleep, worked out from when the phone was locked and unlocked.
import { parseISO } from 'date-fns';
import { shiftDate } from './focusHistory';
import { MINUTES_PER_DAY, toISODate, type TimeRange } from './time';
import type { ISODate } from './types';

/**
 * What Android reports about the screen: the lock screen went away (`unlock`) or came back
 * (`lock`), or the screen turned on or off.
 */
export type ScreenEventKind = 'unlock' | 'lock' | 'on' | 'off';

export interface ScreenEvent {
  at: number; // epoch ms
  kind: ScreenEventKind;
}

/** From and to, epoch ms. */
export type Span = [start: number, end: number];

const MIN_MS = 60_000;
/** A night's sleep is at least this long. */
export const MIN_SLEEP_MIN = 180;
/** Uses of the phone this close together count as one. */
const SAME_USE_MIN = 10;
/** A look at the phone this short, with an hour or more unused either side, doesn't end the night. */
const GLANCE_MIN = 10;
const GLANCE_SIDE_MIN = 60;
/**
 * Nor do several looks within an hour, as short as that in all. They need longer unused either
 * side, so that checking the phone now and then in the evening or morning isn't taken for sleep.
 */
const GLANCES_WITHIN_MIN = 60;
const GLANCES_SIDE_MIN = 90;
/** Sleep times round to this many minutes. */
const ROUND_MIN = 5;
/** Less than this left once tasks are taken out isn't worth suggesting. */
const MIN_SUGGESTION_MIN = 60;

const length = ([s, e]: Span) => e - s;
const longest = (spans: Span[]) => spans.reduce<Span | null>((best, s) => (!best || length(s) > length(best) ? s : best), null);

/**
 * When the phone was in use: its screen on and not locked. A screen lit by a notification or an
 * alarm, over the lock screen, isn't use. A phone with no lock screen reports no locks, so there
 * the screen being on is use.
 */
export function spansInUse(events: readonly ScreenEvent[], from: number, to: number): Span[] {
  const sorted = events.filter((e) => e.at >= from && e.at <= to).sort((a, b) => a.at - b.at);
  // Before the first event, each state is the opposite of what its first change makes it.
  const first = (a: ScreenEventKind, b: ScreenEventKind) => sorted.find((e) => e.kind === a || e.kind === b)?.kind;
  let locked = first('lock', 'unlock') === 'unlock';
  let screenOn = first('on', 'off') === 'off';

  const spans: Span[] = [];
  let since: number | null = screenOn && !locked ? from : null;
  for (const e of sorted) {
    if (e.kind === 'on') screenOn = true;
    else if (e.kind === 'off') screenOn = false;
    else if (e.kind === 'lock') locked = true;
    else {
      locked = false;
      screenOn = true;
    }
    const inUse = screenOn && !locked;
    if (inUse && since === null) since = e.at;
    else if (!inUse && since !== null) {
      spans.push([since, e.at]);
      since = null;
    }
  }
  if (since !== null) spans.push([since, to]);
  return spans;
}

/**
 * The stretches between uses of the phone. Uses close together count as one, and a short look or
 * a few, with long enough unused either side, don't break a stretch (checking the time at 3am).
 */
export function unusedStretches(spans: readonly Span[]): Span[] {
  const uses: Span[] = [];
  for (const [s, e] of spans) {
    const last = uses.at(-1);
    if (last && s - last[1] < SAME_USE_MIN * MIN_MS) last[1] = Math.max(last[1], e);
    else uses.push([s, e]);
  }

  // gaps[i] is the time between uses[i] and uses[i + 1].
  const gaps = uses.slice(1).map((use, i): Span => [uses[i][1], use[0]]);

  /** The gap where `stretch`, which ends with gaps[i], carries on after a look or a few. */
  const carriesOnAt = (stretch: Span, i: number): number | null => {
    let used = 0;
    for (let j = i + 1; j < gaps.length; j++) {
      used += length(uses[j]);
      const awake = uses[j][1] - uses[i + 1][0];
      if (used > GLANCE_MIN * MIN_MS || awake > GLANCES_WITHIN_MIN * MIN_MS) return null;
      const side = (j === i + 1 ? GLANCE_SIDE_MIN : GLANCES_SIDE_MIN) * MIN_MS;
      if (length(stretch) >= side && length(gaps[j]) >= side) return j;
    }
    return null;
  };

  const stretches: Span[] = [];
  for (let i = 0; i < gaps.length; i++) {
    const stretch: Span = [...gaps[i]];
    for (let next = carriesOnAt(stretch, i); next !== null; next = carriesOnAt(stretch, i)) {
      stretch[1] = gaps[next][1];
      i = next;
    }
    stretches.push(stretch);
  }
  return stretches;
}

export interface NightWindow {
  /** Phone use is read from `from` to `to`. */
  from: number;
  to: number;
  /** Sleep starts between these. */
  startsFrom: number;
  startsBy: number;
}

/** The night that ends on `date`: phone use from noon the day before to 14:00, sleep starting 18:00 to noon. */
export function nightWindow(date: ISODate): NightWindow {
  const at = (day: ISODate, hour: number) => {
    const t = parseISO(day);
    t.setHours(hour, 0, 0, 0);
    return t.getTime();
  };
  const eve = shiftDate(date, -1);
  return { from: at(eve, 12), to: at(date, 14), startsFrom: at(eve, 18), startsBy: at(date, 12) };
}

/**
 * The night's sleep: the longest stretch the phone wasn't used, of 3 hours or more, that starts in
 * the window. A stretch still going at `now` has no known end, so it doesn't count.
 */
export function findSleep(events: readonly ScreenEvent[], window: NightWindow, now = Infinity): Span | null {
  const to = Math.min(window.to, now);
  const nights = unusedStretches(spansInUse(events, window.from, to)).filter(
    (s) => s[0] >= window.startsFrom && s[0] <= window.startsBy && length(s) >= MIN_SLEEP_MIN * MIN_MS,
  );
  return longest(nights);
}

export interface SleepSuggestion {
  /** The day it starts on. An end before the start runs past midnight (FR-4.4). */
  date: ISODate;
  startMin: number;
  endMin: number;
  lengthMin: number;
}

/** `range` without the parts any of `cuts` cover. */
function subtract(range: Span, cuts: readonly Span[]): Span[] {
  let pieces = [range];
  for (const [cs, ce] of cuts) {
    pieces = pieces.flatMap(([s, e]): Span[] => [
      [s, Math.min(e, cs)],
      [Math.max(s, ce), e],
    ]).filter((p) => length(p) > 0);
  }
  return pieces;
}

/**
 * The night's sleep as a task for the night that ends on `date`: rounded to 5 minutes, and
 * without the time tasks already cover, keeping the longest part left. `tasks` are that day's
 * and the day before's. Null when there's no sleep, or under an hour of it is left.
 */
export function suggestSleep(
  sleep: Span | null,
  date: ISODate,
  tasks: readonly (TimeRange & { date: ISODate })[],
): SleepSuggestion | null {
  if (!sleep) return null;
  const eve = shiftDate(date, -1);
  const step = ROUND_MIN * MIN_MS;
  // Minutes from the start of `date`; the evening before is negative.
  const minutesOf = (t: number) => {
    const d = new Date(Math.round(t / step) * step);
    const min = d.getHours() * 60 + d.getMinutes();
    const day = toISODate(d);
    return day === date ? min : day === eve ? min - MINUTES_PER_DAY : null;
  };
  const start = minutesOf(sleep[0]);
  const end = minutesOf(sleep[1]);
  if (start === null || end === null) return null;

  const covered = tasks.flatMap((t): Span[] =>
    t.date === date ? [[t.startMin, t.endMin]] : t.date === eve ? [[t.startMin - MINUTES_PER_DAY, t.endMin - MINUTES_PER_DAY]] : [],
  );
  const best = longest(subtract([start, end], covered));
  if (!best || length(best) < MIN_SUGGESTION_MIN) return null;

  const [s, e] = best;
  if (s >= 0) return { date, startMin: s, endMin: e, lengthMin: e - s };
  return { date: eve, startMin: s + MINUTES_PER_DAY, endMin: e <= 0 ? e + MINUTES_PER_DAY : e, lengthMin: e - s };
}
