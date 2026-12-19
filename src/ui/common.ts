import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { repos, ValidationError } from '../db/repositories';
import { isSystemLabel, SYSTEM_LABELS } from '../domain/systemLabels';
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
 * Live lists of labels plus an id -> label map. `undefined` while loading. The result keeps its
 * identity until the labels change, so it is safe to use as a hook dependency.
 */
export interface Labels {
  /** The user's own, by name. */
  list: Label[];
  /** Sleep, Eat and so on (FR-2.6), which are there before they're stored. */
  system: Label[];
  /** Both. */
  byId: Map<string, Label>;
}

export function useLabels(): Labels | undefined {
  const list = useLiveQuery(() => repos.labels.list(), []);
  return useMemo(() => {
    if (!list) return undefined;
    const stored = new Map(list.map((l) => [l.id, l]));
    const system = SYSTEM_LABELS.map((l) => stored.get(l.id) ?? { ...l, updatedAt: 0 });
    const own = list.filter((l) => !isSystemLabel(l.id));
    return { list: own, system, byId: new Map([...own, ...system].map((l) => [l.id, l])) };
  }, [list]);
}

const LABEL_COLORS = ['#4f46e5', '#0891b2', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#db2777', '#7c3aed'];

/** The label list's choice to create one there (FR-2.4). */
export const NEW_LABEL = '__new__';

/** Creates a label in the next color. `own` is the user's labels so far. */
export const createLabel = (name: string, own: Label[]): Promise<Label> =>
  repos.labels.create(name, LABEL_COLORS[own.length % LABEL_COLORS.length]);
