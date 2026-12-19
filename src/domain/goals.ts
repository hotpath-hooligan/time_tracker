import type { Goal, Label } from './types';

/** FR-8.2: a goal's labels, the first one first. */
export const goalLabelIds = (goal: Pick<Goal, 'labelId' | 'otherLabelIds'>): string[] => [
  ...new Set([goal.labelId, ...(goal.otherLabelIds ?? [])]),
];

/** A goal from before they had names goes by its label's, until it is given one. */
export const goalName = (goal: Pick<Goal, 'name'>, firstLabel: Pick<Label, 'name'> | undefined): string =>
  goal.name ?? firstLabel?.name ?? 'Goal';
