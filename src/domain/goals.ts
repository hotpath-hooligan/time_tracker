import type { Goal, ISODate, Label } from './types';

/** FR-8.2: a goal's labels, the first one first. They only describe it: its tasks say which goal they're for (FR-8.3). */
export const goalLabelIds = (goal: Pick<Goal, 'labelId' | 'otherLabelIds'>): string[] => [
  ...new Set([goal.labelId, ...(goal.otherLabelIds ?? [])]),
];

/** A goal from before they had names goes by its label's, until it is given one. */
export const goalName = (goal: Pick<Goal, 'name'>, firstLabel: Pick<Label, 'name'> | undefined): string =>
  goal.name ?? firstLabel?.name ?? 'Goal';

/** FR-8.3: whether a task on `date` can be put towards a goal: one that's still open, and runs on that day. */
export const takesTasksOn = (goal: Pick<Goal, 'startDate' | 'endDate' | 'completedOn'>, date: ISODate): boolean =>
  goal.completedOn === undefined && goal.startDate <= date && date <= goal.endDate;
