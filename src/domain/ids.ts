// FR-11.6: records that two offline devices can create independently get the same id, so sync
// merges them instead of producing duplicates.

import type { ISODate } from './types';

export const MAX_LABEL_LENGTH = 50;

/** Labels can't be renamed in v1 (FR-2.5), so an id derived from the name stays stable. */
export function labelIdFor(name: string): string {
  return `lbl:${name.trim().toLowerCase()}`;
}

/** A day task copied from a routine task on a given date. */
export function dayTaskIdFor(date: ISODate, routineTaskId: string): string {
  return `${date}:${routineTaskId}`;
}
