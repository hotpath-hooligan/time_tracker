// Pure time helpers. No React, Dexie, or Capacitor imports in domain/.

export const MINUTES_PER_DAY = 1440;

export interface TimeRange {
  startMin: number;
  endMin: number;
}

/** "07:30" -> 450. Throws on malformed input. */
export function parseHHmm(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new Error(`Invalid time "${value}", expected HH:mm`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/** 450 -> "07:30". 1440 -> "24:00" (end of day). */
export function formatHHmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 80 -> "1h 20m", 45 -> "45m", 0 -> "0m". */
export function formatDuration(totalMin: number): string {
  const rounded = Math.floor(totalMin);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** Hours as typed, in minutes: "1.5" -> 90. null if it isn't a number of hours of at least a minute. */
export function parseHours(value: string): number | null {
  const minutes = value.trim() === '' ? NaN : Math.round(Number(value) * 60);
  return Number.isFinite(minutes) && minutes >= 1 ? minutes : null;
}

/** The reverse, for a field to edit: 90 -> "1.5". Two decimals are enough to get the same minutes back. */
export const hoursValue = (minutes: number): string => String(Number((minutes / 60).toFixed(2)));

/** FR-2.1, FR-2.2: same-day range, end after start. */
export function isValidRange(r: TimeRange): boolean {
  return (
    Number.isInteger(r.startMin) &&
    Number.isInteger(r.endMin) &&
    r.startMin >= 0 &&
    r.startMin < r.endMin &&
    r.endMin <= MINUTES_PER_DAY
  );
}

/**
 * FR-4.4: a day task whose end is before its start runs past midnight. It is split into this
 * day's part (to 24:00) and the next day's part (from 00:00). An end of 00:00 means midnight,
 * so it stays one task. Returns null for ranges that don't cross midnight.
 */
export function splitAtMidnight(r: TimeRange): { thisDay: TimeRange; nextDay: TimeRange | null } | null {
  if (r.endMin > r.startMin) return null;
  if (r.endMin === 0) return { thisDay: { startMin: r.startMin, endMin: MINUTES_PER_DAY }, nextDay: null };
  if (r.endMin === r.startMin) return null; // 24 hours or a typo: let validation reject it
  return {
    thisDay: { startMin: r.startMin, endMin: MINUTES_PER_DAY },
    nextDay: { startMin: 0, endMin: r.endMin },
  };
}

/** Touching ranges (09:00-10:00 and 10:00-11:00) do not overlap. */
export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  return a.startMin < b.endMin && b.startMin < a.endMin;
}

/** FR-2.3: returns the first range in `others` that overlaps `candidate`, or undefined. */
export function findOverlap<T extends TimeRange>(
  candidate: TimeRange,
  others: readonly T[],
): T | undefined {
  return others.find((o) => rangesOverlap(candidate, o));
}

/** Local calendar date as "YYYY-MM-DD". Uses the device time zone. */
export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
