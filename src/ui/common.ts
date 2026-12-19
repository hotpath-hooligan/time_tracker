import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { repos, ValidationError } from '../db/repositories';
import type { ISODate, Label } from '../domain/types';

/** Validation errors are shown as-is. Anything else is unexpected, so log it and show a generic message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ValidationError) return err.message;
  console.error(err);
  return 'Something went wrong. Please try again.';
}

/** "Completed 19 Dec", for a goal (FR-8.6) or a checklist (FR-12.7). */
export const completedText = (date: ISODate): string => `Completed ${format(parseISO(date), 'd MMM')}`;

/**
 * Live list of labels plus an id -> label map. `undefined` while loading. The result keeps its
 * identity until the labels change, so it is safe to use as a hook dependency.
 */
export interface Labels {
  list: Label[];
  byId: Map<string, Label>;
}

export function useLabels(): Labels | undefined {
  const list = useLiveQuery(() => repos.labels.list(), []);
  return useMemo(() => (list ? { list, byId: new Map(list.map((l) => [l.id, l])) } : undefined), [list]);
}

export const LABEL_COLORS = ['#4f46e5', '#0891b2', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#db2777', '#7c3aed'];
