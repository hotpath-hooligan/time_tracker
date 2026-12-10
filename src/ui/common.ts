import { useLiveQuery } from 'dexie-react-hooks';
import { repos, ValidationError } from '../db/repositories';
import type { Label } from '../domain/types';

/** Validation errors are shown as-is. Anything else is unexpected, so log it and show a generic message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ValidationError) return err.message;
  console.error(err);
  return 'Something went wrong. Please try again.';
}

/** Live list of labels plus an id -> label map. `undefined` while loading. */
export function useLabels(): { list: Label[]; byId: Map<string, Label> } | undefined {
  const list = useLiveQuery(() => repos.labels.list(), []);
  if (!list) return undefined;
  return { list, byId: new Map(list.map((l) => [l.id, l])) };
}

export const LABEL_COLORS = ['#4f46e5', '#0891b2', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#db2777', '#7c3aed'];
