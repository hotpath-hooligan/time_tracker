// FR-2.6: the labels every account has, for everyday time. It counts as time spent like any other, but
// there's nothing to complete in it: no timer, tick or percentage, and so no goals or streaks.
import { labelIdFor } from './ids';
import type { Label } from './types';

type SystemLabel = Omit<Label, 'updatedAt'>;
const make = (name: string, color: string): SystemLabel => ({ id: labelIdFor(name), name, color });

export const SLEEP = make('Sleep', '#7c3aed');
export const CHILL = make('Chill', '#0ea5e9');
export const SYSTEM_LABELS: readonly SystemLabel[] = [
  SLEEP,
  make('Eat', '#d97706'),
  CHILL,
  make('Clean', '#14b8a6'),
  make('Travel', '#64748b'),
  make('Workout', '#e11d48'),
];

const ids = new Set(SYSTEM_LABELS.map((l) => l.id));
export const isSystemLabel = (labelId: string): boolean => ids.has(labelId);
